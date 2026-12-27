using VisualGuard.Api.Localization;
using VisualGuard.Api.Services;
using Xunit;

namespace VisualGuard.Tests;

public class TranslationTests
{
    [Theory]
    [InlineData("專案不存在", "The project does not exist")]
    [InlineData("元素超出視窗寬度 216px", "Element extends 216px past the window width")]
    [InlineData("畫面載入失敗：找不到步驟元素「Details」", "Screen failed to load: Step element \"Details\" not found")]
    [InlineData("測試 #3：無法驗證（Blocked：頁面載入失敗）", "Run #3: cannot verify (Blocked: The page failed to load)")]
    [InlineData("網路未在 5 秒內靜止；CSP 阻擋穩定化樣式", "The network did not become idle within 5 seconds; The CSP blocked the stabilising style")]
    public void Stored_messages_are_translated_including_their_parts(string stored, string english) =>
        Assert.Equal(english, Translator.ToEnglish(stored));

    [Fact]
    public void Json_stored_as_text_is_translated_inside() =>
        Assert.Equal("{\"target\":\"Read-only static server\",\"n\":1}", Translator.ToEnglish("{\"target\":\"唯讀靜態伺服器\",\"n\":1}"));

    [Fact]
    public void Json_with_escaped_characters_is_translated_too()
    {
        var stored = System.Text.Json.JsonSerializer.Serialize(new { target = "唯讀靜態伺服器" });
        Assert.DoesNotContain("唯", stored);
        Assert.Equal("{\"target\":\"Read-only static server\"}", Translator.ToEnglish(stored));
    }

    [Theory]
    [InlineData("plain text")]
    [InlineData("一段沒有翻譯的使用者文字")]
    public void Unknown_text_is_left_as_it_is(string text) => Assert.Equal(text, Translator.ToEnglish(text));

    [Fact]
    public void Reports_keep_the_project_name_as_typed()
    {
        var report = new ReportDocument("測試結果報告", new() { ["專案"] = "圖片" }, [], [], []);
        Translator.Use(true);
        try
        {
            var english = Translator.Report(report, "圖片");
            Assert.Equal("Test result report", english.Title);
            Assert.Equal("圖片", english.Meta["Project"]);
        }
        finally { Translator.Use(false); }
    }
}
