// 안드로이드 앱이 쓰는 통신 라이브러리(OkHttp)가 HTTP/3 를 알리는 서버(Alt-Svc)에 무엇으로 붙나.   OkProbe <서버 IP> <이름표> <시험 인증서>
// 인증서는 run.sh 가 만든 것 하나만 믿고, 이름 edge.test 는 받은 IP 로 바꿔 붙는다.
import java.io.FileInputStream; import java.net.InetAddress; import java.security.KeyStore; import java.security.cert.CertificateFactory; import java.util.List; import javax.net.ssl.*; import okhttp3.*;
public class OkProbe { public static void main(String[] a) throws Exception {
  KeyStore ks = KeyStore.getInstance(KeyStore.getDefaultType()); ks.load(null); try (var in = new FileInputStream(a[2])) { ks.setCertificateEntry("edge", CertificateFactory.getInstance("X.509").generateCertificate(in)); }
  TrustManagerFactory f = TrustManagerFactory.getInstance(TrustManagerFactory.getDefaultAlgorithm()); f.init(ks); X509TrustManager tm = (X509TrustManager) f.getTrustManagers()[0];
  SSLContext x = SSLContext.getInstance("TLS"); x.init(null, new TrustManager[]{tm}, null);
  OkHttpClient c = new OkHttpClient.Builder().sslSocketFactory(x.getSocketFactory(), tm).dns(h -> { try { return List.of(InetAddress.getByName(a[0])); } catch (Exception e) { throw new RuntimeException(e); } }).build();
  for (int i = 1; i <= 5; i++) try (Response r = c.newCall(new Request.Builder().url("https://edge.test/").build()).execute()) { System.out.println(a[1] + " 요청 " + i + ": " + r.protocol() + " (서버가 본 것 " + r.header("X-Proto") + ", Alt-Svc " + r.header("Alt-Svc") + ")"); }
  System.exit(0); } }
