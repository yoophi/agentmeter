# AgentMeter → Stream Deck

로컬 AgentMeter의 Codex·Claude Code 소진율과 DiskMeter의 디스크 사용률을 표시하는 macOS 키 플러그인입니다.
Stream Deck 7.6 이상이 필요하며, 앱에 포함된 Node.js 24를 사용합니다.
추가 npm 의존성이나 OpenAI 인증 설정이 없습니다.

`http://127.0.0.1:9999/api/dashboard`를 30초마다 읽습니다. AgentMeter가
제공하는 한도를 최대 두 개까지 표시합니다. 키를 누르면 대시보드가 열립니다.
70% 이상은 노란색, 90% 이상은 빨간색입니다.

에이전트 한도 하나를 표시하는 키에는 사용률 %를 크게 표시하고, 아래에 같은 길이의
**위쪽 바**(한도 소진율)와 **아래쪽 파란 바**(기간 경과율)를 함께 표시합니다.
USED·TIME 라벨과 바 옆의 비율 숫자는 표시하지 않습니다. 기간 경과율은 API의
`window.started_at`과 `window.resets_at`으로 계산합니다. 창 정보가 없거나
잘못되면 기간 바를 채우지 않습니다.

Claude Code는 **Claude Code 5h**, **Claude Code 1w**(전체 모델),
**Claude Code Fable 1w**의 세 액션을 제공합니다. 여러 키를 배치해도 API 조회는 공유합니다.

**DiskMeter Usage**는 `http://127.0.0.1:9998/api/dashboard`의 루트 디스크(`/`)
사용률을 30초마다 표시합니다. 누르면 9998 포트의 DiskMeter 대시보드를 엽니다.
AgentMeter와 DiskMeter의 연결 실패는 각각 따로 처리합니다.

차트 아래의 텍스트는 모두 숨깁니다. 남은 시간, 여유 용량, 브랜드, 오류 문구를
하단에 표시하지 않습니다. 조회 실패나 캐시 응답에서는 마지막 사용률을 회색으로
표시합니다. 데이터가 전혀 없으면 중앙에 `OFFLINE`, `NO DATA` 등의 상태를 표시합니다.
표시값의 갱신 시점은 서버의 수집 주기를 따르며, 플러그인은 추가 provider 조회를 요청하지 않습니다.

## 설치

AgentMeter 웹 서버를 9999 포트에서 실행한 상태로 이 디렉터리에서:

```sh
npx --yes @elgato/cli link ./com.yoophi.agentmeter.sdPlugin
npx --yes @elgato/cli restart com.yoophi.agentmeter
```

앱에서 새 플러그인을 인식하지 못하면 Stream Deck 앱을 한 번 재실행합니다.
오른쪽 **AgentMeter**의 **Codex Usage**, Claude Code 액션 또는 **DiskMeter Usage**를 빈 키로 드래그합니다.

## 검증

```sh
node --test usage.test.mjs
npx --yes @elgato/cli validate ./com.yoophi.agentmeter.sdPlugin
```

공식 문서: [Manifest](https://docs.elgato.com/streamdeck/sdk/references/manifest/),
[WebSocket API](https://docs.elgato.com/streamdeck/sdk/references/websocket/plugin/).
