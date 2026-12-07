# Kiro 사용량 조회 조사

조사일: 2026-08-24

## 결론

- 개인 계정의 월간 credit은 Kiro의 구독 포털과 대화형 CLI `/usage`에서 조회할 수
  있다. CLI 상태줄에도 현재 사용률과 남은 credit을 표시할 수 있다.
- 공식 문서에서 확인되는 `/usage`는 **대화형 slash command**다. 별도
  `kiro-cli usage` 명령, JSON 출력, 개인 사용량용 공개 API는 현재 문서화되어 있지
  않다. Kiro 공식 저장소에도 기계 판독 가능한 비대화형 명령을 요구하는 이슈가 열린
  상태다.
- `origin/main`에는 이미 [PR #18](https://github.com/yoophi/agentmeter/pull/18)로
  Kiro provider가 병합되어 있다. 다만 현재 체크아웃한 `web-chart-gaps`의 `HEAD`에는
  해당 merge commit이 없고 `origin/main`에만 있다.
- 기존 구현은 `kiro-cli chat --no-interactive "/usage"`의 사람이 읽는 영문 출력을
  파싱한다. 로컬 `kiro-cli 2.19.1`에서는 이 명령이 성공했고 현재 parser가 기대하는
  header·credit·reset 정보를 반환했다. 다만 공식 headless 계약으로 보기는 어려우므로
  Kiro CLI 버전·출력 변화에 취약한 experimental adapter로 취급하는 편이 정확하다.

## 공식 조회 수단

| 수단 | 대상 | 제공 정보 | 자동화 적합성 |
| --- | --- | --- | --- |
| 구독 포털 | 개인 | 현재 plan과 사용 통계 | 낮음: 브라우저 UI |
| CLI `/usage` | 개인 | 현재 사용 통계와 남은 credit | 낮음: 대화형·텍스트 출력 |
| CLI 상태줄 | 개인 | 현재 사용률, 남은 credit | 낮음: TUI 표시 |
| Kiro enterprise dashboard | 관리자 | 기간별 총 credit, tier·IDE/CLI별 집계 | 제한적: 관리자용 집계 UI |

Kiro의 [구독 관리 문서](https://kiro.dev/docs/cli/billing/subscription-portal/)는 IDE의
`Account & Billing`에서 포털을 열어 현재 plan과 사용 통계를 볼 수 있다고 설명한다.
[가격 문서](https://kiro.dev/pricing/)는 포털에서 월간 한도, 사용량, 잔여량을 볼 수
있고 데이터가 적어도 5분마다 갱신된다고 명시한다. 한도는 billing month 시작에
초기화되고, 일반 plan의 미사용 credit은 이월되지 않는다.

Kiro의 [slash command 문서](https://kiro.dev/docs/cli/reference/slash-commands/)는
`/usage`를 “현재 사용 통계와 남은 credit”을 표시하는 명령으로 정의한다. 같은 문서는
slash command가 대화형 chat에서만 사용 가능하다고 명시하며, `/settings display`로
기본 비표시 상태인 상태줄의 현재 사용률·남은 credit segment를 켤 수 있다고 설명한다.

Enterprise의 [usage dashboard 문서](https://kiro.dev/docs/cli/enterprise/monitor-and-track/dashboard/)는
이 화면을 Kiro 관리자 전용으로 규정한다. dashboard의 `Credits consumed`는
일·주·월 기준 총량과 subscription tier 및 client type(IDE/CLI)별 분해를 제공한다.
조회에는 `q:ListDashboardMetrics` 등을 포함한 AWS 권한이 필요하다. 이는 개인 계정의
남은 월간 credit을 polling하는 agentmeter provider와는 목적과 권한 모델이 다르다.

## API와 비대화형 CLI

현재 공식 CLI reference에는 `kiro-cli whoami --format json`처럼 JSON 출력이 명시된
명령은 있지만, account usage를 반환하는 독립 명령이나 JSON schema는 없다.
[headless mode 문서](https://kiro.dev/docs/cli/headless/)는
`kiro-cli chat --no-interactive "prompt"`를 자동화용으로 제공하면서도 interactive
slash command는 headless mode에서 사용할 수 없다고 제한한다. API key 인증도
headless agent 실행용이며, 사용한 credit이 기존 구독 credit에서 차감된다고만
[인증 문서](https://kiro.dev/docs/cli/authentication/)에 설명되어 있다.

따라서 “개인 account usage용 공개 API가 없다”는 결론은 공개된 공식 문서와 전체 CLI
명령 reference에서 해당 surface를 찾을 수 없다는 데 근거한 추론이다. 이를 뒷받침하는
신호로 Kiro 공식 GitHub 저장소의
[#8477](https://github.com/kirodotdev/Kiro/issues/8477)은 `kiro-cli usage --format json`
형태의 비대화형 조회를 요청하며, 현재 workaround가 없고 `/usage`는 대화형 session에서만
쓸 수 있다고 기술한다. 이 이슈는 조사일 현재 열려 있다.

이 때문에 다음 호출은 공식 문서에 명시된 두 기능을 조합한 workaround이지, 문서화된
usage API는 아니다.

```bash
kiro-cli chat --no-interactive "/usage"
```

로컬 `kiro-cli 2.19.1`에서 위 명령을 실행한 결과 exit status 0과 함께 ANSI가 포함된
`Estimated Usage | resets on ... | <plan>` header 및 `Credits (... of ... covered in plan)`
행이 출력됐다. 이는 현재 agentmeter parser와 일치한다. 다만 문서상 보장되지 않으므로
새 CLI가 `/usage`를 slash command로 처리하지 않고 일반 prompt로 처리한다면 credit을
소비할 위험은 남는다.

Reset 시각의 시간대도 확인이 필요하다. Kiro의
[billing FAQ](https://kiro.dev/docs/cli/billing/related-questions/)는 billing month가
매월 1일 00:00 UTC에 시작한다고 설명하지만, `/usage` 출력은 날짜만 제공한다. 현재
agentmeter parser는 그 날짜를 로컬 자정으로 바꾸므로, 공식 UTC 경계가 그대로
적용되는 계정에서는 KST 기준 reset 표시가 9시간 빠를 가능성이 있다.

## 로컬 데이터

이 컴퓨터의 `kiro-cli 2.19.1`과 `~/.kiro`를 값이 아닌 schema/key 위주로 읽기 전용
점검했다. `~/.kiro/sessions/cli/*.json`에는 turn별
`session_state.conversation_metadata.user_turn_metadatas[].metering_usage[]`가 있고,
단위는 `credit`이었다. 그러나 account 전체의 월간 한도·잔여량·reset을 담은 별도
로컬 cache는 발견하지 못했다.

공식 [CLI command 문서](https://kiro.dev/docs/cli/reference/cli-commands/)는 chat session이
자동 저장되고 directory별로 관리된다는 동작만 보장하며, 내부 JSON schema는 공개
계약으로 정의하지 않는다. 로컬 turn 합계는 다른 컴퓨터, IDE, web에서 소비한 credit을
포함하지 않으므로 account 잔여량의 source of truth로 사용할 수 없다.

Kiro 공식 저장소의 사용자 제보
[#10000](https://github.com/kirodotdev/Kiro/issues/10000)에는 IDE의
`state.vscdb`에 `usageBreakdowns.currentUsage`가 있다는 관찰도 있다. 이는 공개 API가
아닌 IDE 내부 저장 형식에 대한 제보이며, 동시 window의 개별 session 귀속에도 쓸 수
없다고 보고되어 있으므로 agentmeter가 직접 의존할 대상으로 권장하지 않는다.

## agentmeter 저장소 현황

Kiro 관련 공개 이력은 다음과 같다.

- [PR #18 — Kiro credit 사용량과 SQLite 히스토리를 지원](https://github.com/yoophi/agentmeter/pull/18):
  2026-08-23 `main`에 병합됨. Kiro 관련 comment, review, CI check는 없었다.
- [merge commit `a800aa7`](https://github.com/yoophi/agentmeter/commit/a800aa7657cd640e954697eb100d7382a4879b51):
  Kiro provider와 문서를 포함한다.
- [release `2026.8.3`](https://github.com/yoophi/agentmeter/releases/tag/2026.8.3):
  위 merge commit을 포함해 2026-08-23 공개됐다.
- 저장소의 공개 issue 5건에는 Kiro 관련 issue가 없다. 다른 PR과 commit에서도 Kiro를
  직접 다룬 항목은 찾지 못했다.

PR #18이 추가한 기존 자료와 구현은 다음과 같다.

- [provider 문서](https://github.com/yoophi/agentmeter/blob/a800aa7657cd640e954697eb100d7382a4879b51/docs/kiro-provider.md)는
  월간 account credit을 source of truth로 삼고, 5분 in-memory cache와 20초 subprocess
  timeout을 설명한다.
- [CLI client](https://github.com/yoophi/agentmeter/blob/a800aa7657cd640e954697eb100d7382a4879b51/src/adapters/outbound/kiro/client.rs)는
  `kiro-cli chat --no-interactive /usage`를 실행한다.
- [parser](https://github.com/yoophi/agentmeter/blob/a800aa7657cd640e954697eb100d7382a4879b51/src/adapters/outbound/kiro/model.rs)는
  ANSI를 제거한 뒤 `Estimated Usage`, `resets on`, `Credits (... of ...)`, 선택적인
  `Overages:` 영문 텍스트를 파싱해 월간 `UsageLimit`으로 바꾼다.
- client test는 실제 Kiro CLI가 아니라 `KIRO_BIN`으로 주입한 fake shell script를
  사용한다. parser test도 고정 문자열 fixture이므로 공식 CLI와의 end-to-end 호환성을
  검증하지는 않는다.

로컬 git 기준 `a800aa7`은 `origin/main`의 ancestor지만 현재
`web-chart-gaps` `HEAD`의 ancestor는 아니다. 즉 현재 브랜치에서 파일 검색만 하면 Kiro
내용이 보이지 않지만, 원격 기본 브랜치에는 이미 기능과 문서가 존재한다.

## 판단과 후속 권장 사항

1. Kiro 지원 자체는 새로 구현할 필요 없이 `origin/main`의 PR #18을 기준으로 삼는다.
   현재 브랜치에서 작업하려면 먼저 최신 `origin/main`을 반영해야 한다.
2. 현 adapter의 설명에서 “공식 non-interactive usage command”라는 표현은 피하고,
   “공식 CLI의 대화형 출력에 의존하는 workaround”로 명시한다.
3. 실제 조회를 유지한다면 지원 Kiro CLI 버전을 기록하고, release 시 실제 로그인 환경의
   smoke test로 exit status와 필수 field를 확인한다. 실패 시 기존 snapshot을 유지하는
   현재 fallback은 보존한다.
4. Kiro [#8477](https://github.com/kirodotdev/Kiro/issues/8477)을 추적해 공식 JSON 명령이
   출시되면 text parser를 즉시 교체한다.
5. `~/.kiro/sessions`의 turn별 credit은 별도의 session analytics 기능에는 활용할 수
   있지만, account quota provider에는 사용하지 않는다.
6. `/usage`의 reset 날짜가 UTC 경계인지 계정 현지 시각인지 확인하고, UTC라면 현재
   local-midnight 변환을 수정한다.
