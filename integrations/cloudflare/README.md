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

폰 브라우저로 같은 주소를 열고 `READ_PASSWORD`로 로그인합니다. 사용자 이름은 아무 값이나 됩니다.

Chrome에 Gopass Bridge가 있으면 기본 로그인 창 대신 Gopass 창이 뜹니다. 비밀번호를 gopass에 저장해 쓰거나,
확장 프로그램 옵션에서 **Provide credentials for basic auth requests**를 끄세요. 이 옵션은 모든 사이트에 적용됩니다.

## 다른 Mac 추가하기

Cloudflare 설정은 다시 하지 않습니다. 같은 `url`과 `token`을 쓰고 `name`만 바꿉니다.
회사 Mac이라면 사용량 정보를 개인 Cloudflare 계정으로 보내도 되는지 사내 정책을 먼저 확인하세요.

1. 추가할 Mac에서 agentmeter를 `2026.12.1` 이상으로 업데이트합니다.

   ```sh
   brew update && brew upgrade yoophi/tap/agentmeter
   agentmeter --version
   ```

2. 이미 설정한 Mac에서 `[relay]` 부분을 복사합니다. 토큰이 들어 있으니 메신저 대신 AirDrop이나 암호 관리 앱으로 옮기세요.

   ```sh
   grep -A3 '^\[relay\]' ~/.config/agentmeter/config.toml | pbcopy
   ```

3. 추가할 Mac에서 이름을 바꿔 붙여넣습니다. 한 번만 실행하세요.

   ```sh
   mkdir -p ~/.config/agentmeter
   (echo; pbpaste | sed 's/^name = .*/name = "work"/') >> ~/.config/agentmeter/config.toml
   chmod 600 ~/.config/agentmeter/config.toml
   ```

4. 실행 중인 agentmeter를 `q`로 끄고 `agentmeter web`을 다시 실행합니다.

1~2분 안에 폰 화면 위쪽에 새 이름이 나타나고, 창은 `Claude Code · home`, `Codex · work`처럼 나뉘어 보입니다.
이름이 같으면 서로 덮어쓰니 꼭 다르게 정하세요.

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
