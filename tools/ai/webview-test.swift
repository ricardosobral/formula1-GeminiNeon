import Cocoa
import WebKit
// usage: wk url width height outprefix js-after-load(seconds:js)...
let a = CommandLine.arguments
let W = Double(a[2])!, H = Double(a[3])!
class D: NSObject, WKScriptMessageHandler, WKNavigationDelegate {
  func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage) { print("LOG", m.body); fflush(stdout) }
  func webViewWebContentProcessDidTerminate(_ w: WKWebView) { print("PROCESS TERMINATED"); fflush(stdout) }
  func webView(_ w: WKWebView, didFail n: WKNavigation!, withError e: Error) { print("FAIL", e) }
  func webView(_ w: WKWebView, didFailProvisionalNavigation n: WKNavigation!, withError e: Error) { print("FAILP", e) }
}
let app = NSApplication.shared; app.setActivationPolicy(.accessory)
let d = D(); let cfg = WKWebViewConfiguration()
cfg.websiteDataStore = .nonPersistent()
cfg.userContentController.add(d, name: "log")
let pre = """
(()=>{const P=m=>webkit.messageHandlers.log.postMessage(String(m));
for(const k of ['error','warn'])console[k]=(...x)=>P(k+': '+x.map(v=>v&&v.stack||v).join(' ').slice(0,900));
addEventListener('error',e=>P('ERR '+e.message+' '+e.filename+':'+e.lineno));addEventListener('unhandledrejection',e=>P('REJ '+(e.reason&&e.reason.stack||e.reason)));
window.__log=P;
let cv=0,tx=0,rb=0,bf=0,n=0;const cs=[];const oc=document.createElement.bind(document);document.createElement=function(t,o){const e=oc(t,o);if(String(t).toLowerCase()==='canvas')cs.push(e);return e};
const G=WebGL2RenderingContext.prototype;const w=(k,f)=>{const o=G[k];G[k]=function(...x){try{f.apply(this,x)}catch(_){}return o.apply(this,x)}};
w('texStorage2D',function(t,l,f,w,h){let s=0;for(let i=0;i<l;i++)s+=Math.max(1,w>>i)*Math.max(1,h>>i);const b=f===0x881A?8:f===0x881B?6:4;tx+=s*b*(t===0x8513?6:1);n++;});
w('texImage2D',function(...x){if(x.length>=9&&x[3]){const b=x[2]===0x881A?8:4;tx+=x[3]*x[4]*b;n++}});
w('renderbufferStorage',function(t,f,w,h){rb+=w*h*4});w('renderbufferStorageMultisample',function(t,s,f,w,h){rb+=w*h*s*(f===0x881A?8:4)});
w('bufferData',function(t,s){bf+=typeof s==='number'?s:s&&s.byteLength||0});
window.__cs=cs;window.__mem=()=>JSON.stringify({canvasMB:Math.round(cs.reduce((a,c)=>a+c.width*c.height*4,0)/1e6),canvases:cs.length,texMB:Math.round(tx/1e6),texN:n,rbMB:Math.round(rb/1e6),bufMB:Math.round(bf/1e6)});
})();
"""
cfg.userContentController.addUserScript(WKUserScript(source: pre, injectionTime: .atDocumentStart, forMainFrameOnly: true))
let win = NSWindow(contentRect: NSRect(x: 60, y: 60, width: W, height: H), styleMask: [.borderless], backing: .buffered, defer: false)
let v = WKWebView(frame: NSRect(x: 0, y: 0, width: W, height: H), configuration: cfg)
v.customUserAgent = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1"
let occ = NSSelectorFromString("_setWindowOcclusionDetectionEnabled:")
if v.responds(to: occ) { typealias Fn = @convention(c) (NSObject, Selector, Bool) -> Void
  unsafeBitCast(v.method(for: occ), to: Fn.self)(v, occ, false); print("occlusion off") } else { print("no occlusion selector") }
v.navigationDelegate = d; win.contentView = v; win.orderFrontRegardless()
v.load(URLRequest(url: URL(string: a[1])!))
var last = 0.0
for (i, s) in a.dropFirst(5).enumerated() {
  let p = s.split(separator: ":", maxSplits: 1); let t = Double(p[0])!; last = max(last, t)
  DispatchQueue.main.asyncAfter(deadline: .now() + t) {
    v.callAsyncJavaScript(String(p[1]), arguments: [:], in: nil, in: .page) { r in
      switch r { case .success(let x): print("JS\(i)", x ?? "nil"); case .failure(let e): print("JS\(i) FAIL", e) }
      fflush(stdout)
      v.takeSnapshot(with: nil) { img, _ in
        if let img = img, let t = img.tiffRepresentation, let b = NSBitmapImageRep(data: t), let o = b.representation(using: .jpeg, properties: [.compressionFactor: 0.7]) { try? o.write(to: URL(fileURLWithPath: a[4] + "\(i).jpg")) }
      }
    }
  }
}
DispatchQueue.main.asyncAfter(deadline: .now() + last + 4) { exit(0) }
app.run()
