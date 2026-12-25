# agentmeter

코딩 에이전트의 사용 한도를 같은 형식으로 보여주는 CLI입니다. 설정한 에이전트들을
한 화면에서 보거나 `--agent <name>`으로 기본 에이전트 또는 추가 Codex 계정 하나를 선택할 수 있습니다.

각 도구의 `/usage`·`/status` 가 보여주는 것과 같은 값 — 한도 소진율과 리셋 시각 — 을
터미널에서 바로 확인하거나 상주시켜 둘 수 있습니다.

```
$ agentmeter --agent claude --no-color
› Current session
  ██████████████████████████████████████░░░░░░░░░░  79% used
  ███████████████████████████████████████████████░  0 hour 4 minutes left
  Resets Aug 18 at 9:30pm (Asia/Seoul)

  Current week (all models)
  ███████████████████████████░░░░░░░░░░░░░░░░░░░░░  57% used
  ███████████████████████████████████████████████░  0 day 3 hour 34 minutes left
  Resets Aug 19 at 1:00am (Asia/Seoul)

  as of 21:25 (1m ago, local cache)

$ agentmeter --agent codex --no-color
  Current week (all models)
  ████████████████████████░░░░░░░░░░░░░░░░░░░░░░░░  50% used
  █████████████████████████████████████░░░░░░░░░░░  1 day 15 hour 5 minutes left
  Resets Aug 20 at 12:31pm (Asia/Seoul)

  as of 21:26 (just now, live fetch)
```

모든 provider는 같은 게이지와 같은 문구를 씁니다.
리셋 시각을 알 수 있으면 날짜와 시간대를 함께 표시합니다.
Codex 의 `/status` 는 남은 비율(`71% left`)로 표시하지만, 여기서는 Claude와 맞춰
**소진율**(`29% used`)로 통일했습니다. `›` 는 지금 적용 중인 한도 표시입니다.

첫 줄은 한도 소진율입니다. 창의 길이와 리셋 시각을 알 수 있으면 둘째 줄에 기간 경과율과 남은 시간을 표시합니다.
창 길이만 있으면 둘째 줄에 `not started`를 표시합니다. 소진율과 경과율을 비교해 사용 속도를 가늠할 수 있습니다.

마지막 줄은 그 숫자가 **언제 기준인지** 밝힙니다. Claude provider는 로컬 캐시를 읽을 수 있어서
방금 조회한 값인지 몇 분 전 값인지 구분되어야 합니다.

## 사용법

### 설치

Homebrew tap으로 설치하고 이후 릴리스도 `brew upgrade`로 받을 수 있습니다.

```bash
brew install yoophi/tap/agentmeter
brew upgrade agentmeter
```

### agentmeter

```bash
agentmeter                              # 설정한 에이전트를 모두 조회
agentmeter --agent claude               # 이번 실행에서 Claude Code만 조회
agentmeter --agent codex --json         # Codex 사용량만 JSON으로 출력
agentmeter --agent glm                   # GLM Coding Plan 5시간 창과 MCP 한도
agentmeter --agent kiro                  # Kiro 월간 credit과 잔여량 표시
agentmeter --agent claude --watch        # Claude Code만 상주 모드로 표시
agentmeter -w                           # 터미널 상주 모드
agentmeter --json                       # 선택한 에이전트의 사용량을 JSON으로 출력

agentmeter config list                   # 설정 보기
agentmeter config get agents             # 값 하나 보기
agentmeter config set agents=claude,codex   # 표시할 에이전트 지정
```

1회 출력은 터미널 폭에 따라 구획을 여러 열로 배치합니다. 폭이 100칸 미만이거나 긴 오류나
할당량 설명이 열에 들어가지 않으면 해당 구획을 세로로 쌓습니다. 상주 화면은 폭과 높이에 맞춰 배치합니다.

여러 에이전트는 동시에 조회하며, 일부 조회가 실패해도 성공한 결과를 표시합니다.
일반 1회 출력과 `--json`은 조회 실패가 하나라도 있으면 종료 코드 `1`을 반환합니다.
`--json`은 선택한 에이전트가 하나면 사용량 객체를, 여러 개면 에이전트 이름을 키로 하는 객체를 출력합니다.
단일 조회가 실패하면 오류를 표준 오류에 쓰고, 여러 에이전트를 조회할 때는 실패한 항목에 `error`를 담습니다.

설정은 `~/.config/agentmeter/config.toml` 에 저장됩니다
(`XDG_CONFIG_HOME` 을 존중합니다).

```toml
agents = ["claude", "codex", "glm", "kiro"]
```

순서가 화면 순서입니다. 파일이나 `agents` 항목이 없으면 등록된 에이전트를 모두 보여줍니다.
`config set agents=…`는 빈 목록과 등록되지 않은 이름을 거절합니다.

`--agent <name>`은 이번 실행에서 `agents` 목록을 대신합니다. 시작할 때 `[[codex_accounts]]`를
등록하기 위해 설정 파일을 읽으므로, 잘못된 TOML이나 유효하지 않은 계정 설정이 있으면 조회 전에 종료합니다.

#### Codex 계정 추가

`CODEX_HOME` 이 다른 Codex 계정(예: 셸 함수 `codex-personal` 로 쓰는 개인 계정)은
`[[codex_accounts]]`로 추가합니다. `agents`를 명시했다면 목록에 추가하거나 `--agent codex-personal`로
선택할 수 있습니다.

```toml
agents = ["claude", "codex", "codex-personal"]

[[codex_accounts]]
name = "codex-personal"        # a-z, 0-9, - 만. 등록된 다른 이름과 중복 불가
display = "Codex (personal)"   # 화면 제목. 생략하면 name
home = "~/.codex-personal"     # 이 계정의 CODEX_HOME
```

`agentmeter config set agents=…` 로 저장해도 `[[codex_accounts]]` 는 남습니다.
`home` 폴더가 없으면 그 계정에 로그인 안내를 보여줍니다.

상주 모드에서 `r`은 기본 정책으로 새로고침, `R`은 공급자 캐시와 백오프를 건너뛴 직접 조회, `q`는 종료입니다.
기본 정책은 캐시 우선이며 `--live`로 시작하면 주기 갱신과 `r` 모두 직접 조회를 사용합니다.
직접 조회가 실패하면 직전 값이 있을 때 오류와 함께 표시합니다.

상주 모드는 조회할 때마다 사용률을 분 단위로 기록해 3행 Sparkline으로 보여줍니다.

```
 › Current session  +3%p
   ██████████████████████████░░░░░░░░  62% used
   ████████████████████████████████░░  0 hour 24 minutes left
   ·····························▅▅▆··
   Resets Aug 18 at 9:30pm (Asia/Seoul)
```

가로축은 각 사용량 창 전체를 나타내므로 바로 위 시간 게이지와 축이 같고,
수집하지 않은 구간은 `·` placeholder로 비어 있습니다. 제목 옆 `+3%p`는 현재 창의
첫 표본 이후 늘어난 양입니다. 실측 표본은 `~/.cache/agentmeter/history.sqlite3`에
저장되며, 재실행해도 같은 사용량 창의 기록을 복원합니다. 이전 버전의
`~/.cache/agentmeter/history/*.json`은 이력 저장소를 처음 열 때 자동으로 가져오고 원본은 보존합니다.

출력이 터미널이 아니면(파이프, `watch` 아래) 자동으로 1회 출력으로 내려갑니다.
전체 화면 TUI 는 alternate screen 을 쓰기 때문에 `watch` 안에서는 동작할 수 없습니다.

### 웹 대시보드

```bash
agentmeter web                  # 캐시 우선, 기본 60초 갱신
agentmeter web --live           # 매 주기 직접 조회
agentmeter web --agent claude   # 이번 실행에서 Claude Code만 표시
agentmeter web --interval 120   # 120초마다 갱신
agentmeter web --port 8080      # 127.0.0.1:8080 고정 포트
agentmeter web --host 0.0.0.0   # 모든 IPv4 인터페이스에 바인딩
```

`web`은 브라우저용 서버와 터미널 상주 화면을 **함께** 띄웁니다. 화면 상단에 서버가
돌고 있다는 사실과 접속 주소가 붙어 있어서, 주소를 확인하려고 스크롤을 되짚을 필요가
없습니다.

```
 agentmeter  Asia/Seoul
 web server running  http://127.0.0.1:54321
```

터미널 화면은 `--watch`와 같습니다 — 같은 게이지에 같은 키(`r`·`R`·`q`)를 쓰고,
`q`로 나가면 웹 서버도 함께 내려갑니다. 두 화면은 하나의 조회 세션을 공유하므로
provider 조회는 화면 수와 무관하게 한 번만 나갑니다. 브라우저에서 새로고침을 누르면
터미널 화면도 같은 값으로 갱신됩니다.

표준 출력이 터미널이 아니면 접속 주소와 `Press Ctrl-C to stop.` 안내를 출력합니다.

기본적으로 `127.0.0.1`과 운영체제가 고른 ephemeral port를 사용합니다. `--port`로 포트를,
`--host`로 바인딩 IP를 지정할 수 있습니다. `--host 0.0.0.0`은 인증과 TLS가 없는
대시보드를 네트워크에 노출할 수 있으므로 신뢰할 수 있는 네트워크에서만 사용하세요.
기본 표시 순서는 설정 파일의 `agents`를 따릅니다. 브라우저 폭에 따라 구획을 여러 열에 배치하거나 세로로 쌓습니다.

사용량은 막대 차트로, 사용량 창의 이력은 영역 차트로 표시합니다. 브라우저는 대시보드 상태를 2초마다 읽고,
공급자 조회는 서버의 갱신 주기나 수동 새로고침 요청에 따라 실행됩니다.
브라우저의 `Refresh`는 서버의 기본 조회 정책을 사용합니다. `Live HTTP`는 Claude Code 구획이 있을 때 표시되며,
선택한 공급자 전체에 직접 조회를 요청합니다. HTML/CSS/JavaScript는 바이너리에 포함되어 외부 CDN이 필요 없습니다.

자세한 내용은 [docs/web-dashboard.md](docs/web-dashboard.md)를 보세요.

### 폰이나 다른 네트워크에서 보기

설정 파일에 `[relay]`를 넣으면 `agentmeter web`이 60초마다 최신 사용량을 본인 Cloudflare Worker로 보냅니다.
폰에서는 Worker 주소를 브라우저로 열어 봅니다. 집과 회사 Mac에 서로 다른 `name`을 주면 한 화면에 나뉘어 보입니다.
Worker 요청은 Mac 두 대와 폰 한 대 기준으로 무료 한도의 약 6%를 씁니다.
제공자 토큰과 이력 차트는 보내지 않으며, 설정이 없으면 아무것도 보내지 않습니다.
설치 방법은 [integrations/cloudflare/README.md](integrations/cloudflare/README.md)를 보세요.

### Stream Deck

`agentmeter web --port 9999`로 실행한 대시보드의 사용률을 Stream Deck 키에 표시할 수 있습니다.
플러그인은 30초마다 대시보드 상태를 읽고, 키를 누르면 대시보드를 엽니다.
Claude Code는 5시간, 전체 모델 주간, Fable 주간 한도를 각각 별도 키에 표시합니다.
`CODEX / P` 키는 대시보드에 `codex-personal` 계정이 있을 때 해당 계정의 전체 모델 주간 한도를 표시합니다.
설치 방법은 [integrations/streamdeck/README.md](integrations/streamdeck/README.md)를 보세요.

## 동작 방식

### Claude Code

**로컬 캐시를 먼저 읽습니다.** Claude Code의
`~/.claude/token-scope-oauth-usage.json`과 마지막 직접 조회 성공 값을 보존한
`~/.cache/agentmeter/claude-usage.json` 중 최신 값을 확인합니다. 최신 캐시가 15분 이내면
캐시에서 바로 응답합니다.

캐시가 없거나 15분보다 오래되면 `GET /api/oauth/usage`를 호출합니다. 인증 오류를 제외한
직접 조회 실패 후에는 기본 조회 정책에서 5분간 재시도를 미룹니다. 이전 캐시가 있으면
그 값에 `refresh failed`를 붙여 표시합니다. `--live`는 캐시와 재시도 대기를 건너뜁니다.

응답에 `cedar_ember` 정보가 있고 계정이 초기화권을 쓸 수 있으면 남은 개수와 확인된 가장 빠른
만료일을 표시합니다. Claude Code 자체 캐시에는 이 정보가 없어, 해당 캐시를 사용하면 초기화권이 표시되지 않습니다.

직접 조회할 때 자격증명은 macOS Keychain(`Claude Code-credentials`), 없으면
`~/.claude/.credentials.json` 에서 **읽기만** 합니다.
토큰 갱신은 일부러 하지 않습니다 — 리프레시 토큰은 회전(rotation)하므로 이 도구가 갱신해
저장하면 Claude Code 본체의 세션을 무효화할 수 있습니다. 대신 조회할 때마다 자격증명을 다시
읽어서, Claude Code 가 갱신해 둔 새 토큰을 자연스럽게 따라갑니다.
만료되면 `claude` 를 한 번 실행하면 됩니다.

자세한 내용은 [Claude 조회 정책](docs/claude-provider.md)을 보세요.

### Codex

`codex app-server` 를 자식 프로세스로 띄우고 `account/rateLimits/read` 를 호출합니다.
HTTP 엔드포인트를 직접 두드리지 않으므로 토큰 관리·갱신은 전부 Codex 가 처리합니다.
`CODEX_BIN` 으로 실행 파일 경로를 바꿀 수 있습니다.
`[[codex_accounts]]` 계정은 같은 방식으로 조회하되 `CODEX_HOME` 만 그 계정의 `home` 으로 바꿔 띄웁니다.

프로토콜과 응답 타입은 Codex 가 스스로 내보내는 스키마를 따릅니다:

```bash
codex app-server generate-json-schema --out ./schema
# GetAccountRateLimitsResponse, RateLimitSnapshot, RateLimitWindow
```

`rateLimitsByLimitId`(다중 버킷)에 항목이 있으면 그 값을 사용합니다. 비어 있거나 누락되면
하위 호환용 `rateLimits`를 사용합니다. 각 한도의 `primary`와 `secondary` 창을 표시합니다.
캐시 계층 없이 매번 직접 조회합니다.

초기화권 정보가 있으면 CLI·TUI·웹에 **Reset credits: N**과 **Known expiry**(확인된 가장 빠른 만료일)를
표시합니다. 상세 정보가 없으면 개수만 표시하며, 정보 없음과 0장은 구별합니다.
상세 목록은 서버에서 일부만 제공할 수 있어 표시된 만료일은 보고된 항목 기준입니다.
Claude와 Codex 모두 `--json`의 `reset_credits` 필드에 `available_count`, `earliest_known_expires_at`,
`label`, `expiry_label`을 담습니다. 정보가 없으면 `reset_credits`는 `null`입니다.
Codex 초기화권은 앱 재실행 후 다시 조회합니다.

자세한 내용은 [Codex app-server 연동](docs/codex-provider.md)을 보세요.

### GLM

Z.ai GLM Coding Plan의 **계정 쿼터**를 읽습니다. 5시간 토큰 창과 월간 MCP 도구 한도를
소진율·리셋 시각과 함께 보여줍니다. 계정 단위 값이라 여러 기기에서 쓴 양이 합산되어
있습니다.

API 키는 `ZAI_API_KEY` → `GLM_TRACKER_ZAI_KEY` → `~/.local/share/opencode/auth.json`의
`zai-coding-plan` 순으로 찾습니다. 이미 GLM을 쓰고 있다면 대개 마지막 경로에 있습니다.

이 조회는 **공식 문서에 없는 내부 엔드포인트**(공식 플러그인이 쓰는 경로)를 사용합니다.
기본 정책에서는 조회 결과를 같은 프로세스에서 1분간 재사용합니다. 이후 갱신에 실패하면 이전 값에
`refresh failed`를 붙여 표시합니다. `--live`와 `R`은 캐시를 건너뜁니다.

자세한 내용은 [GLM Coding Plan 연동](docs/glm-provider.md)을 보세요.

### Kiro

로그인된 공식 CLI에서 `kiro-cli chat --no-interactive "/usage"`를 실행해 월간 구독
credit을 조회합니다. 인증 파일이나 비공개 management API를 직접 읽지 않습니다.
`KIRO_BIN`으로 실행 파일 경로를 바꿀 수 있습니다.

사용량 게이지와 함께 사용 credit, 전체 한도, 잔여 credit, 리셋 시각을 표시합니다.
리셋 시각이 미래이면 리셋 전까지의 일일 사용 예산도 표시합니다. 기본 정책에서는 같은 프로세스에서
조회 결과를 5분간 재사용합니다. `R`과 `--live`는 캐시를 건너뜁니다.

자세한 내용은 [Kiro CLI 연동](docs/kiro-provider.md)을 보세요.

### 로컬 로그를 쓰지 않는 이유

provider의 로컬 대화 로그(`~/.claude/projects/**/*.jsonl`, `~/.kiro/sessions/` 등)는 집계하지 **않습니다.**
로컬 로그에는 그 기기에서 쓴 기록만 남지만 한도는 계정 단위로 합산되므로,
다른 컴퓨터나 웹에서 쓴 양이 빠져 항상 실제보다 낮게 나옵니다.
서버가 판정한 값을 그대로 받아오는 편이 정확합니다.

### 갱신 주기

터미널 상주 모드와 웹 서버의 기본 갱신 주기는 60초입니다. `--interval`에 30초보다 작은 값을 주면 30초로 올립니다.

Claude 직접 조회가 `HTTP 429`를 받으면 양수로 전달된 `Retry-After`를 오류 메시지에 표시합니다.
기본 조회 정책의 재시도 대기는 위의 5분 규칙을 따릅니다.

## 주의

- Claude provider가 쓰는 `/api/oauth/usage` 는 **공개 문서가 없는 내부 엔드포인트**입니다.
  Anthropic 이 언제든 응답 형태를 바꾸거나 없앨 수 있습니다.
- Codex provider가 쓰는 app-server는 Codex가 `[experimental]`로 표시한 인터페이스입니다.
- Kiro provider는 사람이 보는 `/usage` 텍스트를 파싱하므로 CLI 출력 형식 변경의 영향을 받을 수 있습니다.

Claude는 `limits`에 처음 보는 한도 종류가 있어도 소진율과 응답에 포함된 리셋 시각을 표시합니다.
Codex는 `rateLimitsByLimitId`에 추가된 버킷을 같은 방식으로 조회해 사용량을 표시합니다.

## 문서

- [docs/architecture.md](docs/architecture.md) — 계층 경계, 도메인·화면 모델, 실행 모드
- [docs/remote-access-design.html](docs/remote-access-design.html) — 원격 조회 설계
- [docs/architecture-review.html](docs/architecture-review.html) — 헥사고날 아키텍처 전체 리뷰
- [Claude 조회 정책](docs/claude-provider.md) — 캐시 우선 조회, 자격증명, 429 대응
- [Codex app-server 연동](docs/codex-provider.md) — app-server 프로토콜, 응답 처리
- [GLM Coding Plan 연동](docs/glm-provider.md) — 계정 쿼터, API 키 탐색, 한도 매핑
- [Kiro CLI 연동](docs/kiro-provider.md) — credit 수집, 캐시, JSON 출력
- [docs/web-dashboard.md](docs/web-dashboard.md) — 로컬 서버, 갱신 흐름, JSON projection

## 아키텍처

헥사고날 아키텍처를 사용하며 의존성은 바깥에서 안쪽으로만 향합니다. 안쪽 module은
CLI, HTTP, 파일시스템, 프로세스, 터미널 framework를 알지 못합니다.

```mermaid
flowchart LR
    BIN[src/bin<br/>실행 진입점] --> IN[adapters/inbound<br/>CLI와 실행 모드]
    IN --> APP[application<br/>사용 사례와 port]
    APP --> DOM[domain<br/>사용량 규칙]
    OUT[adapters/outbound<br/>공급자·TOML·SQLite] -. port 구현 .-> APP
    PRES[adapters/presentation<br/>plain·TUI·JSON·웹] --> APP
    PRES --> DOM
    BOOT[bootstrap<br/>composition root] --> APP
    BOOT --> OUT
    IN --> PRES
    WEB[Axum + Tokio<br/>local web] --> APP
    WEB --> PRES
```

| 위치 | 책임 | 알면 안 되는 것 |
|---|---|---|
| `src/domain/` | `UsageLimit`, `UsageSnapshot`, `Origin`, 시간 창과 순수 규칙 | provider 응답 타입, I/O, CLI, 화면 문구·색상 |
| `src/application/` | 공급자 검증·병렬 조회, 설정, watch 상태, outbound port | Clap, ratatui, HTTP·파일 구현 |
| `src/adapters/inbound/` | CLI 문법, TUI·웹 실행 모드, application 호출 | provider 내부 구현, 인증·캐시 세부사항 |
| `src/adapters/outbound/` | 외부 응답 파싱, domain 정규화, 설정·히스토리 port 구현 | `Meter`, 게이지·각주 같은 화면 표현 |
| `src/adapters/presentation/` | domain snapshot을 화면 모델로 투영하고 plain·TUI·JSON·웹 출력 | 네트워크, 인증, 설정 파일 저장 |
| `src/bootstrap.rs` | 구체 adapter를 port에 연결 | 비즈니스 규칙과 출력 formatting |
| `src/bin/` | 공개 실행 함수 호출 | application 조립과 실행 workflow |

주요 데이터 흐름은 다음과 같습니다.

```mermaid
flowchart LR
    EXT[외부 provider 응답] --> N[outbound 정규화]
    N --> SNAP[UsageSnapshot]
    SNAP --> USE[application 사용 사례]
    USE --> PROJECT[presentation projection]
    PROJECT --> METER[Meter 화면 모델]
    METER --> OUTPUT[plain · TUI · JSON · 웹]
```

라이브러리의 지원 interface는 `run_agentmeter`입니다.
domain, port, adapter, composition root는 crate-private로 유지합니다. 자세한 설계와 근거는
[docs/architecture.md](docs/architecture.md)와
[아키텍처 리뷰](docs/architecture-review.html)를 보세요.

## 개발 준수 사항

새 기능과 리팩터링은 아래 규칙을 따라야 합니다.

### 의존성과 책임

- domain에는 provider 이름, JSON field, 시간대 문자열, 색상, 렌더링 문구, I/O를 넣지 않습니다.
- application은 사용 사례의 순서와 정책을 소유합니다. caller가 `find → select → fetch` 같은
  호출 순서를 조립하게 만들지 않습니다.
- inbound adapter는 사용자 입력을 application의 의도로 변환합니다. `--live` 같은 CLI 문법을
  domain이나 outbound port에 그대로 전달하지 않습니다.
- outbound adapter는 외부 값을 `UsageSnapshot`으로 정규화합니다. `Meter`, 제목, 각주,
  ANSI 색상 같은 presentation 값을 만들지 않습니다.
- presentation adapter는 조회·인증·파일 저장을 수행하지 않습니다. 같은 문구와 화면 모델은
  `adapters/presentation/model.rs`의 projection을 공유합니다.
- 구체 adapter 생성과 연결은 `bootstrap.rs`에서만 합니다. application 내부에서 production
  adapter를 직접 생성하지 않습니다.
- `src/bin/*`은 대응하는 공개 실행 함수만 호출하는 얇은 진입점으로 유지합니다.

### Interface와 seam

- `UsageSource`, `SettingsRepository`, `HistoryRepository`가 외부 기술을 교체하는 outbound port입니다.
- port에는 application이 필요한 의미만 노출합니다. concrete client, repository, 실행 capability를
  결과 타입에 싣지 않습니다.
- module의 interface는 작게 유지하고 검증·선택·동시성·fallback 같은 복잡성은 implementation
  안에 숨깁니다.
- 테스트를 위해 만든 filesystem·clock·HTTP seam은 implementation 내부에 둡니다. production
  caller가 알 필요가 있는 interface로 승격하지 않습니다.
- 한 adapter만 존재하고 교체 가능성이 검증되지 않은 추상화는 추가하지 않습니다.

### 도메인과 표현

- 한도 이력은 화면 제목이 아니라 안정적인 `LimitId`로 식별합니다.
- 사용률은 domain에서 `0..=100` 범위로 정규화하고, 게이지의 `0.0..=1.0` 변환은 presentation이
  담당합니다.
- 시간대, 현재 시각에 따른 문구, `N% used`, `Resets …`, `not started`는 presentation 관심사입니다.
- plain, TUI, JSON, 웹 출력은 동일한 domain snapshot과 공통 projection을 사용해야 합니다.

### 테스트와 품질 게이트

- 정책 테스트는 caller와 같은 interface를 통과해 observable result를 검증합니다.
- 외부 dependency는 주입하고 테스트 adapter로 교체합니다. 테스트가 실제 HOME, Keychain,
  네트워크, 사용자 설정 파일을 변경해서는 안 됩니다.
- 동작을 변경할 때는 성공뿐 아니라 부분 실패, stale fallback, 알 수 없는 provider 값,
  순서 보존을 함께 검증합니다.
- PR을 올리기 전에 다음 명령이 모두 통과해야 합니다.

```bash
cargo fmt --all -- --check
cargo gc clippy --all-targets -- -D warnings
cargo gc test
```

`cargo gc` 는 Cargo 명령을 그대로 실행한 뒤 현재 `Cargo.lock`/툴체인이 더 이상 쓰지 않는 빌드 산출물을 정리해 `target/` 크기를 줄입니다. [cargo-gc](https://github.com/leostera/cargo-gc)는 `brew tap leostera/cargo-gc https://github.com/leostera/cargo-gc && brew install leostera/cargo-gc/cargo-gc` 또는 `cargo install cargo-gc --locked` 로 설치합니다.

### 새 provider 추가 체크리스트

1. `src/adapters/outbound/<provider>/`에서 외부 응답 타입과 client를 구현합니다.
2. 응답을 표현 값이 없는 `UsageLimit` 목록으로 정규화합니다.
3. `UsageSource` port를 구현해 `UsageSnapshot`을 반환합니다.
4. `bootstrap.rs`에서 `RegisteredAgent`로 등록합니다.
5. provider adapter 테스트와 `UsageSource` interface-level 테스트를 추가합니다.
6. 전용 실행 파일이 필요할 때만 `src/bin/`과 공개 실행 함수를 추가합니다.

현재 알려진 예외와 후속 deepening 작업은 GitHub 이슈로 추적합니다:
[#2](https://github.com/yoophi/agentmeter/issues/2),
[#3](https://github.com/yoophi/agentmeter/issues/3),
[#4](https://github.com/yoophi/agentmeter/issues/4),
[#5](https://github.com/yoophi/agentmeter/issues/5),
[#6](https://github.com/yoophi/agentmeter/issues/6).

## 버전 정책

agentmeter는 zero-padding 없는 CalVer 형식인 `YYYY.M.#`로 버전을 관리합니다.
`YYYY`는 릴리스 연도, `M`은 릴리스 월, `#`는 해당 월의 릴리스 순번입니다.
예를 들어 2026년 8월의 첫 번째 릴리스는 `2026.8.1`, 두 번째 릴리스는
`2026.8.2`입니다.

## 라이선스

[MIT License](LICENSE)

## 설치

```bash
cargo install --path .
```

작업 트리에서 설치한 개발 빌드는 버전에 커밋 해시가 붙습니다 — `2026.8.2-2879224`,
커밋하지 않은 변경이 있으면 `2026.8.2-2879224-dirty`. 릴리즈 태그를 그대로 체크아웃한
깨끗한 트리에서만 `2026.8.2`가 됩니다. 지금 돌고 있는 바이너리가 어떤 코드인지
`agentmeter --version`으로 확인할 수 있습니다.

## 빌드

```bash
cargo gc build --release
cargo gc test
```
