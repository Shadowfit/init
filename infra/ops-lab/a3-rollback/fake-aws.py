#!/usr/bin/python3
"""시험용 서버의 aws 대역. s3://<버킷>/<키> 는 /root/a3/s3/ 아래 파일이고, SSM 파라미터는 params.json 이다.
진짜 AWS 에는 아무것도 보내지 않는다. 모르는 명령은 실패시켜 드러나게 한다."""
import shutil, sys
from pathlib import Path

W = Path("/root/a3")
a = [x for x in sys.argv[1:] if x != "--only-show-errors"]
loc = lambda s: W / "s3" / s[5:] if s.startswith("s3://") else Path(s)
if a[:2] == ["ssm", "get-parameters-by-path"]:
    print((W / "params.json").read_text())
elif a[:2] == ["cloudwatch", "put-metric-data"]:
    pass
elif a[:2] in (["s3", "cp"], ["s3", "sync"]):
    pos = [x for i, x in enumerate(a[2:]) if not x.startswith("--") and a[2:][i - 1] not in ("--exclude", "--region")]
    src, dst = loc(pos[0]), loc(pos[1])
    if a[1] == "sync" or "--recursive" in a:
        if src.is_dir():
            shutil.copytree(src, dst, dirs_exist_ok=True, ignore=shutil.ignore_patterns("locks"))
    elif src.is_file():
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(src, dst)
    else:
        sys.exit(f"fake-aws: 없음 {src}")
else:
    sys.exit(f"fake-aws: 모르는 명령 {a}")
