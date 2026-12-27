using System.Net;
using System.Net.Sockets;

namespace VisualGuard.Api.Security;

public enum AddressKind { Public, Loopback, Private, Forbidden }

/// <summary>Early validation of targets. The worker's proxy enforces the same policy on every connection.</summary>
public static class UrlGuard
{
    private static readonly string[] Metadata = ["169.254.169.254", "100.100.100.200", "fd00:ec2::254"];
    private static readonly (string Net, int Bits)[] Reserved =
    [
        ("0.0.0.0", 8), ("100.64.0.0", 10), ("169.254.0.0", 16), ("192.0.0.0", 24), ("192.0.2.0", 24), ("198.18.0.0", 15),
        ("198.51.100.0", 24), ("203.0.113.0", 24), ("224.0.0.0", 4), ("240.0.0.0", 4),
    ];

    public static AddressKind Classify(IPAddress ip)
    {
        if (ip.IsIPv4MappedToIPv6) ip = ip.MapToIPv4();
        if (Metadata.Contains(ip.ToString())) return AddressKind.Forbidden;
        if (IPAddress.IsLoopback(ip)) return AddressKind.Loopback;
        var b = ip.GetAddressBytes();
        if (ip.AddressFamily == AddressFamily.InterNetwork)
        {
            if (b[0] == 10 || (b[0] == 172 && b[1] is >= 16 and <= 31) || (b[0] == 192 && b[1] == 168)) return AddressKind.Private;
            return Reserved.Any(r => new IPNetwork(IPAddress.Parse(r.Net), r.Bits).Contains(ip)) ? AddressKind.Forbidden : AddressKind.Public;
        }
        if ((b[0] & 0xfe) == 0xfc) return AddressKind.Private;
        // Only global unicast (2000::/3) is public; documentation, 6to4 and Teredo ranges are refused.
        if ((b[0] & 0xe0) != 0x20 || (b[0] == 0x20 && b[1] == 0x02) || (b[0] == 0x20 && b[1] == 0x01 && (b[2] == 0x0d && b[3] == 0xb8 || b[2] == 0 && b[3] == 0)))
            return AddressKind.Forbidden;
        return AddressKind.Public;
    }

    public static Uri Parse(string? url)
    {
        if (!Uri.TryCreate((url ?? "").Trim(), UriKind.Absolute, out var uri) || uri.Scheme is not ("http" or "https"))
            throw new ValidationException("URL 必須是完整的 http 或 https 網址");
        if (uri.UserInfo.Length > 0) throw new ValidationException("URL 不可包含帳號密碼");
        return uri;
    }

    public static async Task<Uri> ValidateAsync(string? url, bool allowLoopback, bool allowPrivate, Func<string, Task<IPAddress[]>>? resolve = null)
    {
        var uri = Parse(url);
        var host = uri.DnsSafeHost;
        IPAddress[] addresses;
        if (IPAddress.TryParse(host, out var literal)) addresses = [literal];
        else
        {
            try { addresses = await (resolve ?? (h => Dns.GetHostAddressesAsync(h)))(host); }
            catch (SocketException) { throw new ValidationException($"無法解析主機名稱：{host}"); }
        }
        if (addresses.Length == 0) throw new ValidationException($"無法解析主機名稱：{host}");
        foreach (var address in addresses)
        {
            switch (Classify(address))
            {
                case AddressKind.Forbidden: throw new ValidationException($"禁止存取的位址：{address}");
                case AddressKind.Loopback when !allowLoopback: throw new ValidationException("目標是本機位址；請在專案中明確啟用「允許 localhost」");
                case AddressKind.Private when !allowPrivate: throw new ValidationException("目標是私有網段；請在專案中明確啟用「允許私有網段」");
            }
        }
        return uri;
    }

    public static string OriginKey(Uri uri) => $"{(uri.HostNameType == UriHostNameType.IPv6 ? uri.Host : uri.Host.ToLowerInvariant())}:{uri.Port}";
}
