// 안드로이드 앱이 쓰는 통신 라이브러리(OkHttp)가 HTTP/3 를 알리는 서버(Alt-Svc)에 무엇으로 붙나.
import java.security.cert.X509Certificate; import javax.net.ssl.*; import okhttp3.*;
public class OkProbe { public static void main(String[] a) throws Exception {
  X509TrustManager tm = new X509TrustManager() { public void checkClientTrusted(X509Certificate[] c, String s) {} public void checkServerTrusted(X509Certificate[] c, String s) {} public X509Certificate[] getAcceptedIssuers() { return new X509Certificate[0]; } };
  SSLContext x = SSLContext.getInstance("TLS"); x.init(null, new TrustManager[]{tm}, null);
  OkHttpClient c = new OkHttpClient.Builder().sslSocketFactory(x.getSocketFactory(), tm).hostnameVerifier((h, s) -> true).build();
  for (int i = 1; i <= 5; i++) try (Response r = c.newCall(new Request.Builder().url(a[0]).build()).execute()) { System.out.println(a[1] + " 요청 " + i + ": " + r.protocol() + " (서버가 본 것 " + r.header("X-Proto") + ", Alt-Svc " + r.header("Alt-Svc") + ")"); }
  try { new OkHttpClient.Builder().protocols(java.util.List.of(Protocol.QUIC, Protocol.HTTP_1_1)).sslSocketFactory(x.getSocketFactory(), tm).hostnameVerifier((h, s) -> true).build().newCall(new Request.Builder().url(a[0]).build()).execute(); System.out.println("QUIC 을 켜도 오류 없음"); } catch (Throwable e) { System.out.println("QUIC 을 강제하면: " + e); }
  System.exit(0); } }
