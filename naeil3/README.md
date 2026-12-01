# 내일 셋

자기 전에 머릿속 할 일을 쏟아내면 Claude가 내일 할 3개만 골라 순서를 정해 주고, 다음 날에는 한 번에 하나씩만 보여 주는 앱입니다.

## 내 컴퓨터에서 실행

```bash
npm install
```

```bash
ANTHROPIC_API_KEY=내_키 npm start
```

브라우저에서 http://localhost:3000 을 엽니다. API 키 없이 화면만 보려면 `npm run mock`을 씁니다.

## 휴대폰에서 쓰기 (Vercel 배포)

1. Vercel에서 이 GitHub 저장소를 가져옵니다.
2. Root Directory를 `naeil3`로 지정합니다.
3. 환경 변수 `ANTHROPIC_API_KEY`에 Claude API 키를 넣고 배포합니다.
4. 안드로이드 크롬으로 배포 주소를 열고 메뉴에서 "홈 화면에 추가"를 누릅니다.

## 설정 (환경 변수)

| 이름 | 기본값 | 설명 |
|---|---|---|
| `ANTHROPIC_API_KEY` | 없음 | Claude API 키. 서버에만 둡니다. |
| `CLAUDE_MODEL` | `claude-haiku-5-5` | 정리에 쓰는 모델. 비교 테스트에서 상위 모델과 통과율이 같았고 가장 쌉니다. |
| `CLAUDE_EFFORT` | `low` | 생각 깊이. |
| `DAILY_LIMIT` | `20` | IP 하나가 하루에 정리할 수 있는 횟수. |

## 모델 비교 테스트

```bash
ANTHROPIC_API_KEY=내_키 node scripts/compare.js
```

같은 입력 10개를 모델별로 두 번씩 돌려 통과율과 1회당 비용을 보여 줍니다. 실제 API를 호출하며 1달러 미만이 듭니다. 프롬프트나 모델을 바꾼 뒤에 다시 돌려 확인합니다.

## 구조

- `api/plan.js`: Claude API를 호출하는 서버 함수
- `public/`: 앱 화면 (할 일은 기기 안에만 저장)
- `server.js`: 로컬 실행용 서버
