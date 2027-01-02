// 아이폰 앱이 쓰는 통신 기능(URLSession, RCTHTTPRequestHandler.mm 과 같은 기본 설정)이 실제로 고른 방식. iOS 가 아니라 macOS 에서 본다.
import Foundation
final class D: NSObject, URLSessionTaskDelegate { func urlSession(_ s: URLSession, task: URLSessionTask, didFinishCollecting m: URLSessionTaskMetrics) { for t in m.transactionMetrics { let ms = (t.responseEndDate ?? Date()).timeIntervalSince(t.fetchStartDate ?? Date()) * 1000; print("  \(t.request.url!.host!) \(t.networkProtocolName ?? "?") 재사용=\(t.isReusedConnection) \(Int(ms))ms") } } }
let s = URLSession(configuration: .default, delegate: D(), delegateQueue: nil)
for u in CommandLine.arguments.dropFirst() { for _ in 0..<6 { let g = DispatchSemaphore(value: 0); var q = URLRequest(url: URL(string: u)!); q.cachePolicy = .reloadIgnoringLocalCacheData; q.timeoutInterval = 20
  s.dataTask(with: q) { _, _, e in if let e = e { print("  오류 \(e.localizedDescription)") }; g.signal() }.resume(); g.wait(); Thread.sleep(forTimeInterval: 1.5) } }
Thread.sleep(forTimeInterval: 1)
