# Ratatui 한글 고정폭 테이블 렌더링 조사

- 조회일: 2026-08-25 (Asia/Seoul)
- 대상 프로젝트: `agentmeter` (`ratatui 0.30.2`, `crossterm 0.29.0`,
  `unicode-width 0.2.2`)
- 조사 범위: Ratatui 및 관련 크레이트의 공식 문서·소스, Unicode 표준

## 결론

> **모든 터미널과 모든 유니코드 조합에서 한글 테이블을 완벽하게 고정폭으로
> 출력한다고 보장하는 Ratatui 라이브러리는 없다.** 다만 현대 한국어에서 주로 쓰는
> 완성형 한글 음절을 대상으로 지원 터미널과 글꼴을 정하면, 별도 테이블 크레이트 없이
> Ratatui 내장 `ratatui::widgets::Table`이 가장 안전하고 단순한 선택이다.

Ratatui 0.30.2의 테이블 셀은 `Text` 렌더러로 이어지고, 텍스트 렌더러는 문자열을
extended grapheme cluster 단위로 순회한 뒤 `unicode-width` 계열의 셀 폭으로 배치한다.
한글 완성형 음절과 정상적인 조합형 자모 음절은 보통 음절당 2칸으로 처리되며, 남은
폭이 1칸뿐이면 2칸짜리 grapheme 전체를 자르고 열 경계를 보존한다.

그러나 애플리케이션은 터미널이 실제로 선택한 글꼴·fallback 글꼴과 glyph advance를
알 수 없다. Unicode UAX #11도 `East_Asian_Width`가 현대 터미널에 바로 적용할 수 있는
완전한 해법이 아니며 터미널별 tailoring이 필요하다고 명시한다. 폭이 ambiguous인
문장부호·기호, 옛한글, 비정상 자모열, emoji/variation selector가 섞이면 Ratatui의
계산과 터미널의 실제 커서 이동이 달라질 수 있다.

## 후보 판정

| 후보 | 현대 완성형 한글 | 모든 환경의 완벽 보장 | 판정 |
|---|---|---|---|
| `ratatui::widgets::Table` 0.30.2 | 좋음 | 불가 | **추천**. 고정 열 폭을 terminal cell 단위로 직접 지정 |
| `ratatui-table` 0.1.0 | 내장 표와 동급 | 불가 | 내장 `Table`의 실험적 분리판이라 한글 폭 정확도 이점 없음 |
| `rat-ftable` 2.2.0 | 내장 렌더러 수준 | 불가 | 대용량 데이터·가상화·양방향 스크롤이 필요할 때만 선택 |
| `ratatui-kit` 0.10.3 table | 완성형 CJK는 처리 | 불가 | 폭 인식 wrapping은 있으나 문자 단위 순회라 분해형 자모 경계에는 부적합 |
| `tabled`, `comfy-table` | 일반 stdout 표에는 양호 | 불가 | Ratatui 네이티브 위젯이 아니며 같은 terminal-width 한계를 공유 |

`ratatui-table` 0.1.0은 README에서 0.1.0의 목표를 내장 `Table`과 동일한 렌더링으로
명시한다. `rat-ftable`은 화면에 보이는 행만 렌더링하는 대용량 표가 목적이며,
`ratatui-core`의 `Text`와 `Buffer`에 의존하므로 문자 폭의 근본 모델은 바뀌지 않는다.

`ratatui-kit`의 0.10.3 표 구현은 `unicode-width`로 CJK 폭을 세지만 wrapping,
truncation, 실제 buffer 기록을 `char` 단위로 순회한다. 완성형 `한`은 한 `char`라서
괜찮지만 NFD/조합형 `한`은 여러 `char`인 하나의 grapheme이다. 따라서 “모든 형태의
한글”을 안전하게 자르고 렌더링하는 후보로 볼 수 없다.

## 내장 `Table`을 추천하는 이유

Ratatui 0.30.2의 `Table::new`는 `Constraint::Length`로 terminal cell 기준 고정 열 폭을
받는다. 각 `Cell`은 `Text`에 렌더링을 위임하고, `Span`은
`UnicodeSegmentation::graphemes(..., true)`로 만든 grapheme와 `CellWidth`를 사용한다.
폭 2 grapheme 뒤의 숨은 셀도 지워 다음 프레임의 잔상을 줄인다.

따라서 다음처럼 **문자 수가 아니라 terminal cell 수**로 열을 지정해야 한다.

```rust
use ratatui::layout::Constraint;
use ratatui::widgets::{Row, Table};

let rows = [
    Row::new(["홍길동", "정상"]),
    Row::new(["Alice", "대기"]),
];

let table = Table::new(
    rows,
    [Constraint::Length(12), Constraint::Length(8)],
)
.column_spacing(1);
```

`format!("{value:<12}")`, `value.len()`, `value.chars().count()`로 padding이나 잘림을
구현하면 안 된다. Rust formatter의 문자열 width는 terminal cell width가 아니며,
UTF-8 byte 수나 scalar 수 역시 한글 표시 폭과 다르다.

## “완벽”을 막는 경계

### 터미널·글꼴 차이

Unicode는 실제 glyph 폭이 글꼴과 layout에 의해 결정된다고 설명한다. 특히 ambiguous
문자는 실행 환경에 따라 1칸 또는 2칸이 될 수 있다. `unicode-width::width()`는 이를
기본 1칸, `width_cjk()`는 일부를 2칸으로 계산하지만, Ratatui 내부 렌더러와 실제
터미널이 어느 쪽을 쓰는지 애플리케이션이 완전히 알아낼 방법은 없다. 일반 한글 음절은
wide라 이 차이를 거의 겪지 않지만, 표 안의 `·`, 특수 기호, emoji에는 영향을 준다.

### 조합형·옛한글

`unicode-width 0.2.2`는 선행 자모를 2칸, 중성·종성 자모를 0칸으로 처리하여 정상적인
조합형 음절이 완성형과 같은 폭이 되도록 한다. Ratatui 내장 렌더러도 grapheme 단위로
보존한다. 그래도 실제 글꼴이 해당 조합이나 옛한글 glyph를 제공하지 않으면 fallback,
겹침, tofu glyph가 생길 수 있다. 외부 입력은 NFC 정규화하는 편이 이식성이 높다.

### 현재 릴리스의 wide-grapheme 결함

현재 릴리스 `ratatui 0.30.2`에는 이중 폭 grapheme과 관련된 확인된 문제가 있다.
`Paragraph::wrap`은 특정 좁은 영역에서 이중 폭 문자를 포함한 단어로 buffer 범위를
넘어 panic할 수 있으며 수정 PR은 2026-08-25 기준 아직 열려 있다. 마지막 buffer 셀의
wide glyph를 좁은 glyph로 바꿀 때 panic하던 문제는 2026-08-22 main에 수정됐지만
0.30.2 릴리스에는 포함되지 않았다. 일반적인 한 줄 `Table::Cell`은 `Paragraph::wrap`을
사용하지 않고 영역 밖 grapheme 전체를 자르므로 첫 문제의 직접 경로는 아니다. 그래도
“Ratatui 0.30.2가 모든 wide text 경계를 완벽히 처리한다”는 주장은 할 수 없다.

## 실무 권고안

1. 현재 프로젝트에서는 새 표 크레이트 대신 `ratatui::widgets::Table`과 명시적
   `Constraint::Length`를 쓴다.
2. 입력이 파일명, clipboard, 외부 API에서 오면 `unicode-normalization`으로 NFC
   정규화한다. 사용자에게 돌려줄 원문 보존이 필요하면 원문과 표시 문자열을 분리한다.
3. 내용으로 열 폭을 계산해야 할 때는 `unicode_width::UnicodeWidthStr::width()`를 쓴다.
   수동 잘림은 grapheme-aware 방식으로 하고 byte/`char` index로 자르지 않는다.
4. `width_cjk()`를 무조건 적용하지 않는다. 한글 음절 폭에는 이득이 없고 ambiguous
   기호 폭을 Ratatui 내부 계산과 다르게 만들어 오히려 어긋날 수 있다.
5. 고정폭 글꼴과 지원 터미널 목록을 제품 요구사항으로 정하고, 최소한 macOS Terminal,
   iTerm2, Kitty/WezTerm 및 Windows Terminal 중 실제 지원 대상을 눈으로 회귀 테스트한다.
6. 표 셀 안에 emoji와 ambiguous 기호가 필요하면 별도 fixture로 두고, 환경별 차이가
   허용되지 않으면 ASCII 대체 표시나 사용자 선택형 width policy를 제공한다.
7. Ratatui 0.30.2 이후 wide-grapheme 수정이 포함된 새 릴리스를 추적한다. main branch를
   바로 의존하기보다 릴리스 후 회귀 테스트를 거쳐 올린다.

## `agentmeter` 현황

`agentmeter`는 이미 `ratatui 0.30.2`와 `unicode-width 0.2.2`를 직접 사용한다. 현재
TUI는 `Table` 위젯을 사용하지 않지만 한국어 오류·상태 문구를 렌더링한다. 로컬에서
TUI 테스트 11개와 `unicode-width 0.2.2`의 `test_jamo`를 실행했으며 모두 통과했다.
이는 `TestBackend`의 논리 셀 검증이므로 실제 terminal/font 조합의 시각 검증을
대체하지 않는다.

plain 출력의 `display_width`는 ANSI escape를 건너뛴 뒤
`UnicodeWidthChar::width()`를 글자별로 더한다. 완성형 한글에는 맞지만 emoji sequence와
문자열 단위 규칙까지 포함하려면 ANSI를 제거한 문자열 구간별로
`UnicodeWidthStr::width()`를 쓰는 쪽이 더 정확하다.

## 공식 출처

- [Ratatui 0.30.2 `Table` API](https://docs.rs/ratatui/0.30.2/ratatui/widgets/struct.Table.html)
- [Ratatui 0.30.2 `Cell`이 `Text`에 렌더링을 위임하는 소스](https://github.com/ratatui/ratatui/blob/ratatui-v0.30.2/ratatui-widgets/src/table/cell.rs)
- [Ratatui 0.30.2 grapheme 및 wide-cell 렌더링 소스](https://github.com/ratatui/ratatui/blob/ratatui-v0.30.2/ratatui-core/src/text/span.rs)
- [Ratatui 0.30.2 `Buffer::set_stringn` 소스](https://github.com/ratatui/ratatui/blob/ratatui-v0.30.2/ratatui-core/src/buffer/buffer.rs)
- [Ratatui 0.30.1 `CellWidth` 소개](https://www.ratatui.rs/highlights/v0301/)
- [`unicode-width 0.2.2` 규칙과 CJK mode](https://docs.rs/unicode-width/0.2.2/unicode_width/)
- [`unicode-width 0.2.2` 한글 자모 테스트](https://github.com/unicode-rs/unicode-width/blob/v0.2.2/tests/tests.rs)
- [Unicode UAX #11: East Asian Width](https://www.unicode.org/reports/tr11/)
- [`ratatui-table` 공식 저장소](https://github.com/ratatui/ratatui-table)
- [`rat-ftable` 공식 소스](https://github.com/thscharler/rat-salsa/tree/master/rat-ftable)
- [`ratatui-kit 0.10.3` table render 소스](https://github.com/yexiyue/ratatui-kit/blob/28d4efff4522f3ed80158948524fa21d2659251e/crates/ratatui-kit/src/components/table/render.rs)
- [Ratatui 이중 폭 grapheme wrap 문제 #2679](https://github.com/ratatui/ratatui/issues/2679)
- [마지막 wide glyph buffer panic 수정 PR #2696](https://github.com/ratatui/ratatui/pull/2696)
