// 앱처럼 좌표 묶음을 보낸다: 330ms 마다 한 묶음, 앞 요청의 답을 받고 다음을 보낸다(usePoseFrameStream.ts 의 inFlight). 시간 제한 8초, 실패하면 0.25·0.75초 뒤 다시.
// 재는 값: 묶음이 준비된 때부터 답이 올 때까지(ready), 요청 하나의 시간(req), 새 연결의 첫 요청(cold).
package main

import ("bytes"; "context"; "crypto/rand"; "crypto/tls"; "encoding/json"; "fmt"; "io"; "net/http"; "os"; "sort"; "strconv"; "sync"; "time"
	"github.com/quic-go/quic-go/http3")

func client(p string) (*http.Client, func()) {
	t := &tls.Config{InsecureSkipVerify: true}
	switch p {
	case "h3": r := &http3.Transport{TLSClientConfig: t}; return &http.Client{Transport: r}, func() { r.Close() }
	case "h2": r := &http.Transport{TLSClientConfig: t, ForceAttemptHTTP2: true}; return &http.Client{Transport: r}, r.CloseIdleConnections
	}
	r := &http.Transport{TLSClientConfig: t, TLSNextProto: map[string]func(string, *tls.Conn) http.RoundTripper{}}
	return &http.Client{Transport: r}, r.CloseIdleConnections
}
func pct(x []float64, p float64) float64 { if len(x) == 0 { return -1 }; sort.Float64s(x); return x[int(float64(len(x)-1)*p)] }

func main() {
	p, url := os.Args[1], os.Args[2]; n, _ := strconv.Atoi(os.Args[3]); sec, _ := strconv.Atoi(os.Args[4]); size, _ := strconv.Atoi(os.Args[5])
	var mu sync.Mutex; var ready, req, cold []float64; var fail, lost int; proto := map[string]int{}
	body := make([]byte, size); rand.Read(body)
	send := func(c *http.Client) (float64, string, error) {
		ctx, x := context.WithTimeout(context.Background(), 8*time.Second); defer x()
		q, _ := http.NewRequestWithContext(ctx, "POST", url, bytes.NewReader(body)); q.Header.Set("Content-Type", "application/json"); t := time.Now()
		r, e := c.Do(q); if e != nil { return 0, "", e }
		_, e = io.Copy(io.Discard, r.Body); r.Body.Close(); if e != nil { return 0, "", e }
		if r.StatusCode != 200 { return 0, "", fmt.Errorf("%d", r.StatusCode) }
		return float64(time.Since(t).Microseconds()) / 1000, r.Proto, nil
	}
	var wg sync.WaitGroup
	for i := 0; i < n; i++ { wg.Add(1); go func(i int) { defer wg.Done()
		c, done := client(p); defer done(); time.Sleep(time.Duration(i*330/n) * time.Millisecond)
		if ms, _, e := send(c); e == nil { mu.Lock(); cold = append(cold, ms); mu.Unlock() }
		start := time.Now()
		for k := 1; k <= sec*1000/330; k++ {
			at := start.Add(time.Duration(k*330) * time.Millisecond); time.Sleep(time.Until(at)); ok := false
			for _, w := range []int{0, 250, 750} {
				time.Sleep(time.Duration(w) * time.Millisecond); ms, pr, e := send(c); mu.Lock()
				if e == nil { req = append(req, ms); ready = append(ready, float64(time.Since(at).Microseconds())/1000); proto[pr]++; ok = true } else { fail++ }; mu.Unlock()
				if ok { break }
			}
			if !ok { mu.Lock(); lost++; mu.Unlock() }
		}
	}(i) }
	wg.Wait(); nr := len(req); over := 0; for _, v := range ready { if v > 1000 { over++ } }
	json.NewEncoder(os.Stdout).Encode(map[string]any{"proto": p, "used": proto, "n": nr, "fail": fail, "lost": lost, "over1s": over,
		"req_p50": pct(req, .5), "req_p95": pct(req, .95), "req_p99": pct(req, .99), "ready_p95": pct(ready, .95), "ready_p99": pct(ready, .99), "cold_p50": pct(cold, .5), "cold_p95": pct(cold, .95)})
}
