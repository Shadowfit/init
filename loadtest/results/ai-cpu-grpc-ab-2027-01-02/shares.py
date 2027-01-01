import glob, re, collections
for run in ("p7-a", "p8-b"):
    S = []
    for f in glob.glob(f"raw/{run}/*.raw"):
        for l in open(f, encoding="utf-8", errors="replace"):
            st, _, n = l.rstrip("\n").rpartition(" ")
            S.append((st.split(";"), int(n)))
    tot = sum(n for _, n in S)
    def inc(pat):
        r = re.compile(pat)
        return 100 * sum(n for st, n in S if any(r.search(x) for x in st)) / tot
    print(run, "samples", tot)
    for name, pat in [("landmarks_to_json", r"_landmarks_to_json"), ("access log", r"uvicorn.*(httptools_impl|h11_impl).*info|^send \(uvicorn/protocols"),
                      ("logging 전체", r"\(logging/__init__"), ("json 인코딩/디코딩", r"\(json/|orjson"), ("pydantic", r"pydantic"),
                      ("spring_client", r"spring_client"), ("grpc", r"\(grpc/"), ("httpx/httpcore", r"httpx|httpcore"), 
                      ("analyzer/판정", r"\(app/(services|core)/"), ("metrics", r"prometheus_client")]:
        print(f"  {name:18} {inc(pat):5.1f}%")
    self_ = collections.Counter()
    for st, n in S: self_[re.sub(r":\d+\)$", ")", st[-1])] += n
    print("  -- 자기 시간 상위"); [print(f"   {100*n/tot:5.1f}% {k[:110]}") for k, n in self_.most_common(12)]
print("== 보정")
for run in ("p7-a", "p8-b"):
    S = []
    for f in glob.glob(f"raw/{run}/*.raw"):
        for l in open(f, encoding="utf-8", errors="replace"):
            st, _, n = l.rstrip("\n").rpartition(" "); S.append((st.split(";"), int(n)))
    tot = sum(n for _, n in S)
    access = sum(n for st, n in S if any("RequestResponseCycle.send (uvicorn" in x and "logging/__init__" in y for x, y in zip(st, st[1:])))
    gz = sum(n for st, n in S if re.search(r"gzip_request\.py|\(gzip\.py|zlib", st[-1]))
    print(run, f"access log {100*access/tot:.1f}%  gzip 자체 {100*gz/tot:.1f}%")
