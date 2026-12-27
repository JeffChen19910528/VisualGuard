import { chromium, firefox, webkit, type Browser, type BrowserContext } from 'playwright';
import type { BrowserName, Viewport } from './types.js';

export const engines = { chromium, firefox, webkit };

export function launch(name: BrowserName, proxyUrl: string): Promise<Browser> {
  return engines[name].launch({
    headless: true,
    proxy: { server: proxyUrl },
    // Stop the browser from talking to anything on its own account.
    args: name === 'chromium' ? ['--disable-background-networking', '--disable-component-update', '--no-pings', '--force-webrtc-ip-handling-policy=disable_non_proxied_udp'] : [],
    firefoxUserPrefs: name === 'firefox' ? { 'network.proxy.allow_hijacking_localhost': true, 'media.peerconnection.enabled': false, 'network.captive-portal-service.enabled': false, 'network.connectivity-service.enabled': false } : undefined,
  });
}

export async function newContext(browser: Browser, viewport: Viewport, storageStatePath?: string): Promise<BrowserContext> {
  const context = await browser.newContext({
    viewport: { width: viewport.width, height: viewport.height },
    deviceScaleFactor: viewport.dpr ?? 1,
    hasTouch: viewport.touch ?? false,
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
    acceptDownloads: false,
    locale: 'zh-TW',
    timezoneId: 'Asia/Taipei',
    storageState: storageStatePath || undefined,
  });
  // Deterministic randomness so repeated runs render the same content.
  await context.addInitScript('for(const k of ["RTCPeerConnection","webkitRTCPeerConnection","RTCDataChannel","WebTransport"]){try{Object.defineProperty(window,k,{value:undefined})}catch{}}');
  await context.addInitScript('(()=>{let s=1234567;Math.random=()=>(s=(s*16807)%2147483647)/2147483647;})()');
  return context;
}
