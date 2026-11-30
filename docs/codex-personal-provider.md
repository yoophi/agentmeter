# Codex 개인 계정(codex-personal) 사용량 표시 설계

- 작성일: 2026-11-30
- 상태: 구현 (브랜치 `feat/codex-accounts-config`, 2026-11-30)
- 관련: [Codex provider app-server 연동](./codex-provider.md)

## 목표

셸 함수 `codex-personal` 로 쓰는 **개인 ChatGPT 계정의 Codex 한도**를 회사 계정 Codex 와 나란히 보여 준다.

```zsh
# ~/.zshrc
codex-personal() { CODEX_HOME="$HOME/.codex-personal" codex - "$@"; }
```

두 계정은 `CODEX_HOME` 만 다르다. 로그인 정보(`auth.json`)와 설정이 각 폴더에 따로 있다. 지금 agentmeter 는 기본 `CODEX_HOME`(`~/.codex`)으로만 `codex app-server` 를 띄우므로 회사 계정 한도만 보인다.

## 지금 구조

| 위치 | 하는 일 |
|---|---|
| `src/adapters/outbound/codex/client.rs` `spawn()` | `codex app-server` 를 자식 프로세스로 띄운다. 환경 변수는 부모 것을 그대로 물려준다 |
| `src/adapters/outbound/codex/source.rs` `CodexUsageSource` | 필드 없는 struct. `fetch()` 가 client 를 부른다 |
| `src/bootstrap.rs` | provider 를 `RegisteredAgent { name, display, source }` 로 등록한다. 이름이 설정(`agents = [...]`), 기록 파일, 웹 대시보드의 provider 키가 된다 |
| 웹 대시보드·Hammerspoon `agent-meter.lua` | `/api/dashboard` 의 provider 목록을 그대로 그린다. 이름을 따로 알 필요가 없다 |
| Stream Deck `usage.mjs` | action 마다 provider 이름을 고정해 둔다 (`com.yoophi.agentmeter.codex` → `codex`) |

## 설계

### 1. `CodexUsageSource` 에 `CODEX_HOME` 을 넣는다

```rust
#[derive(Debug, Default, Clone)]
pub struct CodexUsageSource {
    /// None 이면 부모 환경을 그대로 쓴다 (지금 동작).
    pub home: Option<PathBuf>,
}
```

- `client::fetch(home: Option<&Path>)` 로 바꾸고, `spawn()` 에서 `home` 이 있으면 `.env("CODEX_HOME", home)` 를 붙인다.
- `home` 폴더가 없으면 app-server 를 띄우지 않고 `FetchError` 로 "`~/.codex-personal` 이 없습니다. `codex-personal login` 으로 로그인하세요"를 돌려준다. 그러면 app-server 가 빈 폴더를 새로 만들어 로그인 안 된 상태로 응답하는 일을 막는다.
- 기존 `codex` provider 는 `CodexUsageSource::default()` 로 등록해서 동작이 바뀌지 않는다.

### 2. 설정 파일에 Codex 계정을 추가한다

`~/.config/agentmeter/config.toml` 에 `CODEX_HOME` 이 다른 Codex 계정을 적는다. 적은 계정마다 provider 가 하나씩 생긴다.

```toml
agents = ["claude", "codex", "codex-personal", "glm", "kiro"]

[[codex_accounts]]
name = "codex-personal"          # provider 이름. agents·--agent·기록·대시보드에 쓰인다
display = "Codex (personal)"     # 화면 제목. 없으면 name
home = "~/.codex-personal"       # CODEX_HOME. `~` 를 펼친다
```

- **기본 `codex` 는 그대로 둔다.** 기본 `CODEX_HOME`(`~/.codex`)을 쓰는 지금 provider 이고, 설정이 없어도 동작한다.
- **표시 순서와 켜고 끄기는 지금처럼 `agents` 가 정한다.** `codex_accounts` 에 적기만 하고 `agents` 에 넣지 않으면 보이지 않는다.
- **이름 규칙:** `[a-z0-9-]+`, 기본 provider 이름(`claude`, `codex`, `glm`, `kiro`)과 겹치면 안 된다. 계정끼리도 겹치면 안 된다. 어기면 설정을 읽을 때 오류를 낸다.
- **기록 분리:** 기록(`FileHistoryRepository`)은 provider 이름으로 나뉘므로 두 계정의 사용량 추이가 섞이지 않는다. 계정 이름을 바꾸면 기록이 새로 시작된다.

**구현에서 바뀌는 점**

| 위치 | 변경 |
|---|---|
| `src/adapters/outbound/config.rs` `StoredSettings` | `codex_accounts: Vec<CodexAccount>` 필드 추가 (`#[serde(default)]`) |
| `src/application/settings.rs` `Settings` | `codex_accounts` 를 함께 들고 검증(이름 규칙, 중복) |
| `src/bootstrap.rs` | 지금은 provider 를 먼저 등록하고 설정을 나중에 읽는다. 순서를 바꿔 **설정을 먼저 읽고**, `codex_accounts` 마다 `CodexUsageSource { home }` 을 등록한다 |
| `src/application/usage.rs` `AgentInfo` | `name`·`display` 가 `&'static str` 이다. 구현에서는 타입을 바꾸지 않고, 설정에서 읽은 문자열을 프로세스 수명 동안 붙잡아(`Box::leak`) 넘겼다. `AgentInfo` 가 `Copy` 라서 타입을 바꾸면 고칠 곳이 많다. 설정을 실행 중에 다시 읽게 되면 `String` 으로 바꾼다 (`bootstrap.rs` 의 `shortcut:` 주석) |
| `config.rs` `save()` | 지금은 `agents` 만 다시 써서 파일을 덮는다. 그대로 두면 `agentmeter config set agents=…` 를 실행할 때 `[[codex_accounts]]` 가 지워진다. 구현에서는 파일을 읽어 `agents` 만 바꾸고 다시 쓴다(전체 구조 왕복). 주석은 지금처럼 남지 않는다 |

**사용 예**

```sh
# 1. config.toml 에 [[codex_accounts]] 를 적는다
# 2. 표시 목록에 넣는다
agentmeter config set agents=claude,codex,codex-personal,glm,kiro
# 3. 확인
agentmeter --agent codex-personal
```

### 3. 표시

- TUI, plain, `--json`, 웹 대시보드, Hammerspoon 패널은 provider 목록을 그대로 그리므로 **고칠 곳이 없다.** `display` 값이 제목으로 나온다.
- Stream Deck 은 action 이 provider 이름에 묶여 있어 계정마다 action 을 하나씩 더 둬야 한다 (2단계, 필요할 때).
  - 고정 action 대신 속성 창에서 provider 이름을 고르는 action 하나로 바꾸면 계정이 늘어도 플러그인을 고칠 필요가 없다.

### 하지 않는 것

- **기본 `codex` 를 설정으로 옮기는 일:** 기본 provider 는 설정 없이 동작해야 한다.
- **CLI 로 계정 추가하기** (`agentmeter config codex_accounts…`): 한 번 적고 끝나는 설정이라 파일을 직접 고친다. 필요해지면 추가한다.
- **Claude 같은 다른 provider 의 다중 계정:** 이번 범위는 Codex 뿐이다. 같은 방식(`[[claude_accounts]]` + 설정 폴더 환경 변수)으로 넓힐 수 있다.

## 바뀌는 파일

| 파일 | 변경 |
|---|---|
| `src/adapters/outbound/codex/client.rs` | `fetch`·`spawn` 이 `home: Option<&Path>` 를 받아 `CODEX_HOME` 을 설정 |
| `src/adapters/outbound/codex/source.rs` | `CodexUsageSource { home }`, 폴더가 없을 때의 오류 |
| `src/adapters/outbound/config.rs` | `codex_accounts` 읽기, 저장할 때 보존 |
| `src/application/settings.rs` | `codex_accounts` 검증 |
| `src/bootstrap.rs` | 설정을 먼저 읽고 계정 provider 등록 |
| `README.md`, `docs/codex-provider.md` | 설정 예와 계정 분리 설명 |
| (2단계) `integrations/streamdeck/...` | Stream Deck action |

## 시험

- **단위 테스트** (`source.rs` 의 `FakeCodex` 재사용): 가짜 `codex` 스크립트가 받은 `$CODEX_HOME` 을 파일에 적게 한다.
  - `home: Some(dir)` 이면 그 값이 전달된다.
  - `None` 이면 부모 환경 값 그대로다.
  - 없는 폴더를 주면 프로세스를 띄우지 않고 오류를 돌려준다.
- **설정 테스트:**
  - `[[codex_accounts]]` 를 읽어 provider 가 등록된다.
  - 이름이 기본 provider 와 겹치거나 규칙에 맞지 않으면 오류가 난다.
  - `agents=…` 저장 뒤에도 `[[codex_accounts]]` 가 남아 있다.
  - 설정 파일이 없으면 지금과 같은 기본 목록이 나온다.
- **실제 확인:**
  - `agentmeter --agent codex-personal` 이 개인 계정 한도를 보여 준다.
  - 같은 시각 `codex-personal` 의 `/status` 와 값이 같다.
  - `agentmeter --agent codex` 결과는 바뀌지 않는다.

## 확인할 것

- `codex app-server` 가 `CODEX_HOME` 의 `auth.json` 으로 계정을 고르는지. 셸 함수가 같은 방식으로 동작하므로 그럴 것으로 보지만, 1단계 구현 뒤 실제 응답으로 확인한다.
- 두 app-server 를 동시에 띄워도 문제가 없는지. 지금도 provider 마다 따로 띄우고 끝나면 종료하므로 겹칠 일은 짧다.

## 구현 결과 (2026-11-30)

- 테스트 167개 통과, clippy 경고 없음. 새 테스트는 아래와 같다.
  - `CODEX_HOME` 전달
  - `home` 이 없을 때 부모 환경 유지
  - 없는 폴더면 프로세스를 띄우지 않음
  - 계정 읽기와 `~` 펼치기
  - 이름 규칙
  - 저장 뒤 계정 보존
- 임시 설정(`XDG_CONFIG_HOME`)으로 실제 조회했다.
  - `--agent codex-personal` 이 주간 62% 를 보여 줬다.
  - 같은 시각 `--agent codex`(회사)는 93% 였다. **두 계정이 따로 조회됨을 확인했다.**
- `config set agents=…` 뒤에도 `[[codex_accounts]]` 가 남았다.
- 모르는 이름과 기본 provider 와 겹치는 이름(`codex`)은 오류로 거절된다.
