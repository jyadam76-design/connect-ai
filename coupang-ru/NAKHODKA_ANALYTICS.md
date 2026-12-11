# Находка 앱에 검색 분석 붙이기 — Claude 데스크톱용 작업 지시문

아래 **"붙여넣을 지시문"** 전체를 복사해서, Находка 앱을 만든 **Claude 데스크톱 대화**(또는 그 프로젝트 폴더를 연 새 대화)에 붙여넣으세요.
기록은 `https://coupang-ru.pages.dev/stats.html` 에서 **앱: Находка 앱** 을 골라 확인합니다.

---

## 붙여넣을 지시문

```
이 Находка 앱(https://nakhodka-app.web.app, Firebase Hosting)에 익명 검색 분석을 붙여줘.
기록 서버는 이미 만들어져 있어: https://coupang-ru.pages.dev/api  (CORS로 nakhodka-app.web.app 허용됨)
먼저 코드를 읽고, 이 앱이 쿠팡 검색을 어떻게 하는지(링크만 여는지, 자체 쿠팡 파트너스 API를 쓰는지) 나한테 설명한 다음
아래 두 방식 중 맞는 것을 골라서 진행해줘. 바꾸기 전에 계획을 먼저 보여줘.

[방식 A — 상품 검색을 이 서버로 하는 경우 (앱이 아직 자체 파트너스 API가 없을 때 추천)]
GET https://coupang-ru.pages.dev/api/search?q=<한국어 검색어>&ru=<사용자가 입력한 러시아어 원문>&src=<유입경로>&app=nakhodka
응답: { "products": [{ "id", "name", "price", "image", "url", "rocket", "freeShipping" }], "link": "<쿠팡 파트너스 검색 링크>" }
 - 오류 시: 503 {"error":"not_configured"}, 400 {"error":"bad_keyword"}(검색어 50자 초과 등), 502 {"error":"upstream"}
 - 이 호출만으로 검색어·결과 수·오류가 서버에 자동 기록됨 (따로 search 이벤트 보내지 말 것 — 중복됨)
 - "Найти на Coupang" 버튼은 응답의 link, 상품 카드는 각 상품의 url(이미 파트너스 추적 링크)을 열기
 - 상품명은 한국어라서, 앱에 이미 있는 번역 기능으로 러시아어로 보여주면 좋음

[방식 B — 앱이 이미 자기 방식으로 검색·링크를 만드는 경우]
검색·클릭 로직은 그대로 두고, 이벤트만 보내줘:
POST https://coupang-ru.pages.dev/api/log   (본문은 JSON 문자열, navigator.sendBeacon 으로 text/plain 전송)
 - 검색 1번마다:   {"type":"search","app":"nakhodka","ko":"<한국어 검색어>","ru":"<러시아어 원문>","src":"<유입경로>","status":"ok|empty|error","results":<결과 수>}
     status: 결과 있음=ok, 결과 0개=empty, 검색 실패=error  (결과 수를 모르면 results 생략)

[두 방식 공통 — 클릭과 실패 기록]
 - 쿠팡으로 나가는 클릭: {"type":"click","app":"nakhodka","kind":"product|search|app","ko":"...","ru":"...","productId":"<있으면>"}
     kind: 상품 카드=product, "Найти на Coupang" 같은 검색 결과 열기=search, 쿠팡 앱 열기=app
     ("Списки от Находки" 목록 안의 상품 클릭은 product로)
 - 러시아어→한국어 번역 실패로 검색을 못 했을 때: {"type":"translate_fail","app":"nakhodka","ru":"...","detail":"<오류 메시지>"}
 - 서버에 연결 자체를 못 했을 때(네트워크·타임아웃): {"type":"api_fail","app":"nakhodka","ko":"...","ru":"...","detail":"..."}
 - src(유입경로) 예: typed(직접 입력), voice(음성), budget/gift/topic/precise("Попробуйте так" 예시 버튼 종류), list(목록), history

[보내는 함수 예시]
function track(type, data = {}) {
  const body = JSON.stringify({ type, app: "nakhodka", ...data });
  try {
    if (navigator.sendBeacon?.("https://coupang-ru.pages.dev/api/log", new Blob([body], { type: "text/plain" }))) return;
    fetch("https://coupang-ru.pages.dev/api/log", { method: "POST", body, keepalive: true }).catch(() => {});
  } catch {}
}
 - 기록이 실패해도 앱 동작에는 절대 영향이 없게 (try/catch, await 하지 말 것)

[지켜야 할 것]
 - 개인정보는 보내지 말 것: 이름, 이메일, 전화번호, 로그인 ID, 기기 ID 등. 검색어·결과·클릭만.
 - 화면 하단 안내에 러시아어 한 줄 추가:
   "Для улучшения сервиса мы анонимно сохраняем поисковые запросы — без имени, IP-адреса и других личных данных."
 - 쿠팡 파트너스 고지 문구는 그대로 유지.
 - Firebase 프로젝트 설정(firebase.json의 hosting 대상 등)은 바꾸지 말 것.

다 되면 로컬에서 확인하고, 검색 2~3번 해서 개발자 도구 네트워크 탭에 /api/log(또는 /api/search) 요청이 204/200으로 가는지 보여준 다음,
내가 승인하면 firebase deploy 로 배포해줘.
```

---

## 배포 후 확인
1. `https://nakhodka-app.web.app` 에서 2~3번 검색하고 상품을 하나 눌러 봅니다.
2. `https://coupang-ru.pages.dev/stats.html` → 앱 선택에서 **Находка 앱** → **불러오기**
3. **📱 앱별 비교** 에 Находка 줄이 생기고, 인기 검색어에 방금 검색이 보이면 완성입니다.

## 다른 주소에서도 쓰려면
Находка를 다른 도메인으로 옮기면, Cloudflare Pages → coupang-ru → 설정 → 변수 및 비밀에 Text 변수
`ALLOWED_ORIGINS` = `https://새주소` 를 넣고 다시 배포하세요. (`nakhodka-app.web.app`, `nakhodka-app.firebaseapp.com` 은 기본 허용)
