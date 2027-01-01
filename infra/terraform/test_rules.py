"""`terraform test` 가 못 보는 규칙을 .tf 파일을 읽어 확인한다 (#1518). 규칙 번호는 tests/rules.tftest.hcl 과 같다.

terraform test 는 lifecycle(prevent_destroy)을 읽지 못하고, 이름을 아는 자원만 본다 —
새로 추가한 포트·버킷·권한 연결은 여기서 «전부 훑어» 잡는다.

    python infra/terraform/test_rules.py -v
"""

import pathlib
import re
import unittest

ROOT = pathlib.Path(__file__).resolve().parent


# 왼쪽부터 훑는다. 문자열을 먼저 집어야 그 속의 # 이나 /* 를 주석으로 안 본다.
TOKEN = re.compile(
    r'(?P<string>"(?:\\.|[^"\\\n])*")|(?P<heredoc><<-?(?P<tag>[\w-]+)\n.*?^[ \t]*(?P=tag)$)|(?P<comment>/\*.*?\*/|(?:#|//)[^\n]*)',
    re.S | re.M,
)


def strip_comments(text):
    """주석을 빼고 heredoc 은 빈 문자열로 바꾼다 — 그 속의 글은 설정이 아닌데 블록·자원처럼 읽힌다."""

    def replace(token):
        if token.group("string"):
            return token.group()
        return '""' if token.group("heredoc") else ""

    return TOKEN.sub(replace, text)


def read_tf():
    """모든 .tf 를 주석을 뺀 한 덩어리로."""
    return strip_comments("\n".join(p.read_text(encoding="utf-8") for p in sorted(ROOT.glob("*.tf"))))


def block_body(text, start):
    """text[start] 의 여는 중괄호와 짝이 맞는 곳까지의 안쪽. 문자열 속 중괄호는 세지 않는다."""
    depth = 0
    for token in re.finditer(r'"(?:\\.|[^"\\\n])*"|[{}]', text[start:]):
        depth += {"{": 1, "}": -1}.get(token.group(), 0)
        if depth == 0:
            return text[start + 1 : start + token.start()]
    raise ValueError("닫는 중괄호가 없다")


def resources(text, kind):
    """{이름: 본문}. 한 줄 선언과 하이픈이 든 이름도 잡는다."""
    pattern = r'(?m)^[ \t]*resource\s+"%s"\s+"([\w-]+)"\s*(?=\{)' % re.escape(kind)
    return {m.group(1): block_body(text, m.end()) for m in re.finditer(pattern, text)}


def value(body, key):
    found = re.search(r"(?m)(?:^|\{)[ \t]*%s[ \t]*=[ \t]*(.+?)[ \t]*$" % key, body)
    return found.group(1) if found else None


def role_of(body):
    """`aws_iam_role.x.name` 과 `.id` 는 같은 값이다. `count` 로 만든 역할의 `[0]` 도 읽는다. 다른 모양이면 None."""
    found = re.fullmatch(r"aws_iam_role\.([\w-]+)(?:\[0\])?\.(?:name|id)", value(body, "role") or "")
    return found.group(1) if found else None


class Rules(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tf = read_tf()

    def test_1_data_volume_cannot_be_destroyed(self):
        body = resources(self.tf, "aws_ebs_volume")["data"]
        lifecycle = re.search(r"\blifecycle\s*(?=\{)", body)
        inner = block_body(body, lifecycle.end()) if lifecycle else ""
        self.assertEqual("true", value(inner, "prevent_destroy"), "[규칙 1] 데이터 디스크의 삭제 방지가 없다.")

    def test_3_only_80_and_443_are_open(self):
        rules = resources(self.tf, "aws_vpc_security_group_ingress_rule")
        self.assertTrue(rules, "[규칙 3] 들어오는 규칙을 하나도 못 찾았다.")
        for name, body in rules.items():
            ports = (value(body, "from_port"), value(body, "to_port"))
            self.assertIn(ports, [("80", "80"), ("443", "443")], f"[규칙 3] {name} 이 80·443 말고 다른 포트를 연다.")
            # "-1" 은 포트 번호와 상관없이 전부 연다
            self.assertEqual('"tcp"', value(body, "ip_protocol"), f"[규칙 3] {name} 의 프로토콜이 tcp 가 아니다.")
        # 위 자원 말고 다른 방식으로 여는 길
        self.assertNotIn('"aws_security_group_rule"', self.tf, "[규칙 3] 다른 종류의 보안 그룹 규칙이 있다.")
        for name, body in resources(self.tf, "aws_security_group").items():
            self.assertNotRegex(body, r"(?m)^\s*(dynamic\s+\"ingress\"|ingress\b)", f"[규칙 3] {name} 안에 ingress 가 있다.")

    def test_5_every_bucket_blocks_public_access(self):
        buckets = set(resources(self.tf, "aws_s3_bucket"))
        self.assertTrue(buckets, "[규칙 5] 버킷을 하나도 못 찾았다.")
        blocked = set()
        flags = ["block_public_acls", "block_public_policy", "ignore_public_acls", "restrict_public_buckets"]
        for body in resources(self.tf, "aws_s3_bucket_public_access_block").values():
            target = re.fullmatch(r"aws_s3_bucket\.(\w+)\.id", value(body, "bucket") or "")
            if target and all(value(body, flag) == "true" for flag in flags):
                blocked.add(target.group(1))
        self.assertEqual(set(), buckets - blocked, "[규칙 5] 공개 차단이 빠진 버킷이 있다.")

    def test_8_no_extra_policy_on_host_role(self):
        attachments = resources(self.tf, "aws_iam_role_policy_attachment")
        inline = resources(self.tf, "aws_iam_role_policy")
        for name, body in [*attachments.items(), *inline.items()]:
            self.assertIsNotNone(role_of(body), f"[규칙 8] {name} 이 어느 역할에 붙는지 읽을 수 없다.")
        self.assertEqual(
            ['"arn:aws:iam::aws:policy/AmazonSSMManagedInstanceCore"'],
            [value(body, "policy_arn") for body in attachments.values() if role_of(body) == "host"],
            "[규칙 8] 서버 역할에 다른 정책이 붙었다.",
        )
        self.assertEqual(
            ["data.aws_iam_policy_document.host.json"],
            [value(body, "policy") for body in inline.values() if role_of(body) == "host"],
            "[규칙 8] 서버 역할의 인라인 정책이 검사한 문서 하나가 아니다.",
        )
        # 위 두 자원을 거치지 않고 권한을 얹는 길
        self.assertNotRegex(
            self.tf,
            r'"aws_iam_policy_attachment"|\b(managed_policy_arns|inline_policy|source_policy_documents|override_policy_documents)\b',
            "[규칙 8] 이 시험이 따라가지 못하는 방식으로 정책을 붙인다.",
        )

    def test_9_github_roles_share_the_main_only_trust(self):
        self.assertEqual(
            1, self.tf.count("sts:AssumeRoleWithWebIdentity"), "[규칙 9] GitHub 신뢰 정책이 하나가 아니다."
        )
        roles = resources(self.tf, "aws_iam_role")
        self.assertTrue([n for n in roles if n.startswith("github")], "[규칙 9] GitHub 역할을 못 찾았다.")
        for name, body in roles.items():
            trust = value(body, "assume_role_policy") or ""
            # 문서를 가공해 넘기면(replace 등) terraform test 가 본 것과 달라진다
            self.assertRegex(trust, r"^data\.aws_iam_policy_document\.\w+\.json$", f"[규칙 9] {name} 의 신뢰 정책이 문서 그대로가 아니다.")
            if name.startswith("github"):
                self.assertEqual("data.aws_iam_policy_document.github_assume.json", trust, f"[규칙 9] {name} 이 다른 신뢰 정책을 쓴다.")


class Parsing(unittest.TestCase):
    """검사를 빠져나가던 입력들."""

    def test_comments_are_removed_but_strings_are_kept(self):
        text = strip_comments('a = "x/*"\n/*\nprevent_destroy = true\n*/\nb = "#y" # z\n')
        self.assertNotIn("prevent_destroy", text)
        self.assertNotIn("z", text)
        self.assertIn('"x/*"', text)
        self.assertIn('"#y"', text)

    def test_heredoc_contents_are_not_read_as_configuration(self):
        text = strip_comments(
            'resource "t" "x" {\n  from_port = 22\n  description = <<-EOT\n'
            '    lifecycle {\n      prevent_destroy = true\n    }\n'
            'resource "t" "x" {\n  from_port = 443\n}\n  EOT\n}\n'
        )
        self.assertNotIn("prevent_destroy", text)
        self.assertEqual("22", value(resources(text, "t")["x"], "from_port"))

    def test_single_line_and_hyphenated_resources_are_found(self):
        text = 'resource "aws_s3_bucket" "unprotected" {}\nresource "t" "debug-ssh" {\n  from_port = 22\n}\n'
        self.assertEqual(["unprotected"], list(resources(text, "aws_s3_bucket")))
        self.assertEqual("22", value(resources(text, "t")["debug-ssh"], "from_port"))


if __name__ == "__main__":
    unittest.main()
