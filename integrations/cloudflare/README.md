# AgentMeter → Cloudflare Worker

집과 회사처럼 여러 Mac의 `agentmeter web`이 보낸 마지막 사용량을 저장했다가 폰이나 다른 네트워크의 브라우저에 보여줍니다.
Worker는 Anthropic·OpenAI 같은 서비스 제공자에게 요청하지 않습니다. 구조와 선택 이유는
[설계 문서](../../docs/remote-access-design.html)에 있습니다.

## 설치

Cloudflare 계정이 필요합니다. 이 디렉터리에서 실행합니다.

```sh
npx wrangler@4 login
npx wrangler@4 d1 create agentmeter        # 출력된 database_id 를 wrangler.toml 에 넣습니다
npx wrangler@4 d1 migrations apply agentmeter --remote
npx wrangler@4 deploy                      # 출력된 https://agentmeter.<계정>.workers.dev 를 적어 둡니다
```

쓰기 토큰과 읽기 비밀번호는 `openssl rand -hex 16`으로 하나씩 따로 만들어 등록합니다.
둘 다 등록하기 전에는 모든 요청이 401입니다.

```sh
npx wrangler@4 secret put WRITE_TOKEN
npx wrangler@4 secret put READ_PASSWORD
```

`~/.config/agentmeter/config.toml`에 추가하고 `agentmeter web`을 다시 실행합니다.
토큰이 들어 있으므로 `chmod 600 ~/.config/agentmeter/config.toml`을 권장합니다.

```toml
[relay]
name = "home"   # Mac마다 다르게. a-z, 0-9, - 만 32자까지
url = "https://agentmeter.<계정>.workers.dev"
token = "<WRITE_TOKEN>"
```

회사 Mac에는 `name = "work"`처럼 이름만 바꾸고 같은 `url`과 `token`을 넣습니다. Cloudflare 설정은 한 번이면 됩니다.
이름이 같으면 서로 덮어쓰니 꼭 다르게 정하세요. 폰에서는 `Claude Code · home`, `Codex · work`처럼 나뉘어 보입니다.
회사 Mac은 사내 정책에서 사용량 정보를 개인 Cloudflare 계정으로 보내도 되는지 먼저 확인하세요.

폰 브라우저로 같은 주소를 열고 사용자 이름 `agentmeter`와 `READ_PASSWORD`로 로그인합니다.

## 값이 올라오지 않을 때

터미널 화면이 떠 있는 동안에는 전송 오류를 출력하지 않습니다. `agentmeter web | cat`으로 실행하면
`agentmeter relay: …` 오류를 볼 수 있습니다. 폰 화면의 `home just now · work 12m ago`는 Mac별로 마지막 값을 받은 시각입니다.
5분 안에 값을 보낸 Mac이 한 대도 없으면 상태 점이 빨간색으로 바뀝니다.

더 쓰지 않는 Mac은 이름으로 지웁니다.

```sh
npx wrangler@4 d1 execute agentmeter --remote --command "DELETE FROM latest WHERE name = 'work'"
```

## 검증

```sh
node --test handler.test.mjs   # Node.js 22.13 이상
```
