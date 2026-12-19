// Prints a URL to PDF through WKWebView's print operation, the print path
// Safari uses. Playwright cannot print from WebKit, so this is the way to
// check a print stylesheet against Safari without opening the print dialog.
// See docs/year-in-review.md ("Printing").
//
//   swiftc -O scripts/webkit-print.swift -o /tmp/webkit-print
//   /tmp/webkit-print <url> <out.pdf> [marginPt|default] [windowWidth] [windowHeight] [portrait|landscape] [js]
//
// The window size matters: in WebKit print, viewport units and media queries
// follow the window, so print at more than one size. `js` runs in the page
// before printing.
import AppKit
import WebKit

let args = CommandLine.arguments
let url = URL(string: args[1])!
let out = URL(fileURLWithPath: args[2])
let marginArg = args.count > 3 ? args[3] : "default"
let winW = args.count > 4 ? Double(args[4])! : 1200
let winH = args.count > 5 ? Double(args[5])! : 900
let landscape = args.count > 6 && args[6] == "landscape"
let js = args.count > 7 ? args[7] : ""

class Delegate: NSObject, WKNavigationDelegate {
  let window: NSWindow
  init(window: NSWindow) { self.window = window }
  func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
    DispatchQueue.main.asyncAfter(deadline: .now() + 3) { if !js.isEmpty { webView.evaluateJavaScript(js) { r, e in FileHandle.standardError.write("js \(String(describing: r)) \(String(describing: e))\n".data(using: .utf8)!) } } }
    DispatchQueue.main.asyncAfter(deadline: .now() + 5) {
      let info = NSPrintInfo.shared.copy() as! NSPrintInfo
      info.paperSize = landscape ? NSSize(width: 792, height: 612) : NSSize(width: 612, height: 792)
      info.orientation = landscape ? .landscape : .portrait
      if let m = Double(marginArg) {
        info.topMargin = m; info.bottomMargin = m; info.leftMargin = m; info.rightMargin = m
      }
      info.jobDisposition = .save
      info.dictionary()[NSPrintInfo.AttributeKey.jobSavingURL] = out
      FileHandle.standardError.write("margins t\(info.topMargin) l\(info.leftMargin) scale \(info.scalingFactor)\n".data(using: .utf8)!)
      let op = webView.printOperation(with: info)
      op.showsPrintPanel = false
      op.showsProgressPanel = false
      op.view?.frame = NSRect(x: 0, y: 0, width: info.paperSize.width, height: info.paperSize.height)
      op.runModal(for: self.window, delegate: self, didRun: #selector(self.done(_:success:contextInfo:)), contextInfo: nil)
    }
  }
  @objc func done(_ op: NSPrintOperation, success: Bool, contextInfo: UnsafeMutableRawPointer?) {
    FileHandle.standardError.write("printed \(success)\n".data(using: .utf8)!)
    exit(success ? 0 : 1)
  }
  func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) { print(error); exit(2) }
  func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) { print(error); exit(2) }
}

let app = NSApplication.shared
app.setActivationPolicy(.accessory)
let window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: winW, height: winH), styleMask: [.titled], backing: .buffered, defer: false)
let web = WKWebView(frame: window.contentView!.bounds)
window.contentView!.addSubview(web)
let d = Delegate(window: window)
web.navigationDelegate = d
web.load(URLRequest(url: url))
DispatchQueue.main.asyncAfter(deadline: .now() + 60) { print("timeout"); exit(3) }
app.run()
