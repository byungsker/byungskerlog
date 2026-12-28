# Firestore 이관 검증 PoC

> **이관 기록:** 아래 내용은 Neon에서 Firestore로 전환할 때 수행한 POC 단계와 당시 dual-write 설정을 기록합니다. 현재 앱 runtime과 App Hosting build는 Firestore를 사용하며, 이 문서의 당시 backend 기본값 설명은 현행 설정이 아닙니다.

## 당시 staging 이관 검증 (2026-12-24)

- Firestore Standard `asia-east1`에는 snapshot 검증으로 확인한 6,621개 문서가 있습니다. 11개 Prisma model의 source/target digest와 tag 관계가 일치했습니다.
- Vercel Blob에서 Firebase Storage로 이미지 71개를 복사했고, Firestore의 55개 문서 URL을 갱신했습니다. 기존 Vercel Blob URL은 0개이며 Firebase URL 71개가 HTTP 200을 반환했습니다.
- Firebase App Hosting staging rollout은 [081034f](https://github.com/byungsker/byungskerlog/commit/081034fb1dd60d991a41b98bd3a07f9a4d27553c)에서 성공했습니다. live runtime environment에는 `DATABASE_URL`과 `DATABASE_URL_UNPOOLED`가 없습니다.
- 게시물 페이지와 Firestore-backed public APIs는 staging에서 HTTP 200을 반환했습니다. 게시물 응답은 `s-maxage=3600`을 제공했고 반복 요청에서 `Age`가 증가했습니다.
- 이 staging 검증은 운영 도메인 cutover가 아닙니다. 기존 Vercel production은 `main` 병합과 최종 cutover 전까지 그대로 운영됩니다.

## 현재 staging 상태 (2026-12-28)

- project는 복구되어 `ACTIVE`이고 기존 billing account 연결이 켜져 있습니다. Firestore Standard database와 Storage bucket은 `asia-east1`에 있습니다.
- 이전 read-only 점검에서는 Firestore 문서 6,632개, Storage object 71개, composite index 19개(`READY`)를 확인했습니다. 이 수치는 아래의 최신 Production snapshot 동기화 전 기록입니다.
- App Hosting rollout은 commit [`eb87360`](https://github.com/byungsker/byungskerlog/commit/eb87360bdd5e58727f5b7a1ec742194fe5a514f9)에서 성공했고, Cloud Run revision `byungskerlog-staging-build-2026-12-28-008`는 `Ready`이며 트래픽 100%를 받습니다. revision environment에는 Firebase 설정과 OpenAI secret reference가 있으며 `DATABASE_URL` 계열 변수는 없습니다.
- 2026-12-28 live smoke check에서는 홈페이지, posts/tags/series/books/about API, sitemap과 robots.txt가 HTTP 200을 반환했습니다. 앞선 ISR 확인에서는 게시물 응답의 `s-maxage=3600`과 반복 요청의 CDN cache hit를 확인했습니다.
- Firebase Authentication Google 로그인을 staging에서 완료했고, `/api/auth/session`이 검증된 session user를 반환하며 관리자 글쓰기 화면에 접근할 수 있습니다. App Hosting proxy가 전달하는 same-origin browser 요청은 허용하고 cross-site 요청은 계속 거부합니다.
- 관리자 화면에서 synthetic draft로 OpenAI SNS 변환을 실제 호출해 성공을 확인했고, 검증 뒤 해당 draft를 삭제했습니다. App Hosting request log에도 변환 API HTTP 200이 기록됐습니다.
- commit [`1119815`](https://github.com/byungsker/byungskerlog/commit/111981544bd9f659ce92625e0681c84006d30266)의 App Hosting rollout `build-2026-12-28-010`은 성공했고 revision `byungskerlog-staging-build-2026-12-28-010`이 100% 트래픽을 받습니다. 홈페이지와 about, posts, tags, series, books, page API, sitemap, robots.txt가 HTTP 200을 반환하고 공개 posts API는 98개 글을 반환합니다. about과 글 상세의 `s-maxage=3600`도 확인했습니다.
- Google Analytics와 AdSense client 및 글 광고 3개 slot 설정을 App Hosting build/runtime에 전달했고 게시물 응답에서 세 slot 설정이 모두 확인됩니다. 새 App Hosting backend에는 `blog.byungsker.com`, `byungskerlog.com`, `www.byungskerlog.com` domain mapping을 만들고 Firebase Auth 허용 domain에도 등록했습니다. 현재 DNS는 아직 Vercel을 가리킵니다.
- `/api/books/search`는 현재 Vercel Production에서도 `ALADIN_API_KEY`가 없어 HTTP 500을 반환합니다. Vercel 환경 변수 목록과 현재 Firebase project의 Secret Manager에서 해당 key를 찾지 못해 책 검색 API는 이관 후에도 성공 검증이 막혀 있습니다.
- App Hosting runtime에는 Neon 연결 설정이 없고, 로컬 `.env.local`에서도 `DATABASE_URL`과 `DATABASE_URL_UNPOOLED`를 제거했습니다. Vercel Production은 최종 DNS cutover 전까지 현재 운영/rollback 대상으로 남아 있어 Neon을 계속 사용합니다.
- 운영 도메인은 기존 Vercel에 남아 있습니다. production cutover와 `main` 병합은 아직 하지 않았습니다.

## 최신 Production snapshot 동기화 (2026-12-28)

Vercel Production의 direct Neon 연결을 읽기 전용으로 사용해 현재 Firestore database를 최신 snapshot으로 다시 맞췄습니다. 변경된 문서는 덮어쓰고 snapshot에 없는 기존 staging 문서 17개를 제거한 뒤, 모든 model의 전체 field digest와 파생 집계 digest를 재검증했습니다.

| 데이터               | Firestore 문서 수 |
| -------------------- | ----------------: |
| Post                 |                99 |
| Series               |                 7 |
| Book                 |                 0 |
| PostView             |             2,274 |
| ReadingSession       |               363 |
| Page                 |                 1 |
| Draft                |                29 |
| CustomSnippet        |                 0 |
| Tag                  |               288 |
| AIKnowledgePreset    |                 1 |
| AIKnowledgeReference |                 0 |
| uniqueKeys           |               683 |
| postViewVisitors     |             1,958 |
| uniqueVisitors       |             1,426 |
| **전체**             |         **7,129** |

게시물 tag link 439개, 초안 tag link 113개도 일치했습니다. Vercel Blob URL 71개를 Firebase Storage로 다시 복사하고 55개 문서의 URL을 갱신했습니다. 동기화 후 425개 콘텐츠 문서를 다시 검사해 Vercel Blob URL이 0개임을 확인했습니다. Vercel Production은 계속 운영 중이므로 cutover 직전에는 그동안 발생한 추가 쓰기를 마지막으로 다시 동기화해야 합니다.

이 PoC는 Prisma/Neon 데이터를 Firestore Emulator에서 검증하고, 승인된 Firebase staging project로 Production snapshot을 한 번 복사할 수 있다. Emulator 검증에서는 각 model의 문서 수와 전체 field digest를 비교한 뒤 관계 조회, 기본값, unique slug, view distinct 집계, reading session upsert, cascade delete를 확인한다.

Emulator 검증 경로는 실제 Firebase Firestore에 쓰지 않는다. 이관 검증 script는 `.env.local`에서 Neon credential을 읽지 않는다. 검증할 때는 승인된 개발 또는 운영 Neon endpoint의 read-only `DATABASE_URL`을 프로세스 환경으로 명시해야 한다. 운영 Neon은 `FIRESTORE_POC_SOURCE=production`으로 지정한다. 두 모드 모두 허용된 Neon endpoint만 읽고, 연결 값은 로그나 파일에 출력하지 않는다.

## Production snapshot을 production Firestore로 복사

`migrate-production-to-firestore.ts`는 Production Neon에서 Prisma model을 읽어 production Firebase project `byungskerlog`의 기본 Firestore database에 한 번 복사한다. 이 과정은 Neon에 select query만 보내며, live Firestore가 비어 있지 않거나 Emulator 환경이면 실행을 거부한다. 복사 후 model별 문서 수와 source/target digest, tag 관계, unique key mapping을 다시 확인한다. 기존 staging project `byungskerlog-sql-connect-poc`는 대상이 아니며 데이터도 덮어쓰지 않는다.

실행 환경에 아래 변수를 프로세스 범위로만 설정해야 한다. Vercel Production의 직접 연결 값은 `POSTGRES_URL_NON_POOLING`이며, 이 값을 스크립트용 `DATABASE_URL`에 전달한다. 연결 값은 파일·명령 기록·로그에 저장하지 않는다.

- `DATABASE_URL`: Vercel Production의 direct Neon connection string
- `FIRESTORE_PROJECT_ID`: `byungskerlog`
- `FIRESTORE_LIVE_MIGRATION_CONFIRM`: `copy-production-neon-to-firestore`
- `FIRESTORE_EMULATOR_HOST`: 설정하지 않음

```bash
npx tsx lib/firebase-firestore-poc/migrate-production-to-firestore.ts
```

전체 이관을 반복해야 하면 Firestore 문서를 임의로 덮어쓰지 말고 먼저 대상 database 상태를 조사한다. 이 스크립트는 기존 문서와 병합하거나 삭제하지 않는다.

과거 staging 이관에서 Production snapshot을 `byungskerlog-sql-connect-poc`의 `asia-east1` Firestore로 복사하고 전체 digest를 대조했다. production project `byungskerlog`로의 별도 복사는 quota 승인과 project 생성 후 진행한다. 대상이 빈 Firestore인지 확인한 뒤 위 스크립트를 실행해야 한다. App Hosting rollout과 DB runtime 이관이 끝난 현재 `apphosting.yaml`에는 Neon secret이 없다. Prisma는 로컬 migration 도구의 devDependency로만 남아 있다.

## 실행

저장소 루트에서 실행한다.

Firebase CLI 15.39.0의 Firestore Emulator 실행에는 JDK 25 이상이 필요하다. Homebrew 기준으로 아래처럼 현재 shell에서만 설정한다.

```bash
brew install openjdk@25
export JAVA_HOME="$(brew --prefix openjdk@25)/libexec/openjdk.jdk/Contents/Home"
export PATH="$(brew --prefix openjdk@25)/bin:$PATH"

npx --yes firebase-tools@15.39.0 \
  --config lib/firebase-firestore-poc/firebase.json \
  --project demo-byungskerlog-firestore \
  emulators:exec --only firestore \
  'npx tsx lib/firebase-firestore-poc/verify-migration.ts'
```

검증 script는 명시적으로 전달한 `DATABASE_URL`만 사용하며 Neon에는 select query만 실행한다. 운영 검증은 `FIRESTORE_POC_SOURCE=production`과 운영 `DATABASE_URL`을 프로세스 환경에 전달한다.

## 문서 model

- `posts/{id}`에는 Post scalar field와 `tagIds` 배열을 저장한다. `seriesId`, `bookId`, `linkedShortPostId`는 scalar reference로 유지한다.
- `drafts/{id}`도 `tagIds` 배열을 사용한다. Tag 조회는 `array-contains` query로 수행한다.
- `series`, `books`, `tags`, `pages`, `customSnippets`, `aiKnowledgePresets`는 root collection에 저장한다. `AIKnowledgeReference`는 해당 preset의 `references` subcollection으로 옮긴다.
- `postViews`와 `readingSessions`는 top-level event collection을 유지해 기간 조건 query를 지원한다. compound unique `(postId, sessionId)`는 deterministic document path로 보장한다.
- `postViewVisitors`와 `uniqueVisitors`는 이벤트에서 계산한 집계 collection이다. identity 원문은 집계 문서에 저장하지 않고 SHA-256 기반 document ID만 사용한다. 이벤트 추가는 view event와 두 집계 문서를 transaction으로 함께 갱신하고, post 삭제는 per-post 및 전역 집계를 함께 조정한다.
- Post/Tag/Series/Book/Page의 unique key는 `uniqueKeys` collection에 예약한다. Firestore 자체에는 SQL unique constraint나 foreign key가 없으므로 관련 write/delete는 server transaction 또는 cascade routine에서 보장해야 한다.
- PostgreSQL `COUNT(DISTINCT visitor)` 및 `GROUP BY`는 Firestore query로 그대로 옮길 수 없다. distinct visitor는 migration 중 rollup으로 만들고, 새 이벤트마다 transaction에서 갱신한다. runtime은 Firestore aggregation query와 reading session 문서 집계로 같은 API 값을 만든다.

## 분석 API Emulator 연결

초기 PoC에서는 `FIRESTORE_ANALYTICS_BACKEND`와 `FIRESTORE_CONTENT_BACKEND`로 Firestore read 경로를 선택하고, `FIRESTORE_CONTENT_SYNC_ENABLED=true`로 Prisma/Neon write 뒤의 Firestore dual-write를 시험했다. 현재 backend helper 기본값은 Firestore이며 앱 runtime은 Firestore만 사용한다.

공개 detail 페이지의 `revalidate = 3600`과 on-demand `revalidatePath` 설정은 유지한다. 이 문서 아래의 두 문단은 초기 dual-write 설계 기록이며, 현재 데이터 write는 Firestore에만 저장한다.

초기 dual-write에서는 SQL write 뒤 Firestore sync가 실패할 수 있어 별도 복구가 필요했다. 이 dual-write path는 현재 앱 runtime에 사용되지 않는다.

Emulator를 실행하는 별도 terminal에서 아래 환경변수를 지정해 Next.js를 실행한다.

```bash
FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 \
FIREBASE_PROJECT_ID=demo-byungskerlog-firestore \
FIRESTORE_ANALYTICS_BACKEND=firestore \
FIRESTORE_CONTENT_BACKEND=firestore \
FIRESTORE_CONTENT_SYNC_ENABLED=true \
npm run dev
```

이 PoC의 full verification은 Emulator 안에서 snapshot, data checks, Next.js API handler checks를 순서대로 실행한다.

```bash
FIRESTORE_ANALYTICS_BACKEND=firestore \
FIRESTORE_CONTENT_BACKEND=firestore \
FIRESTORE_CONTENT_SYNC_ENABLED=true \
npx --yes firebase-tools@15.39.0 \
  --config lib/firebase-firestore-poc/firebase.json \
  --project demo-byungskerlog-firestore \
  emulators:exec --only firestore \
  'npx tsx lib/firebase-firestore-poc/verify-migration.ts && npx tsx lib/firebase-firestore-poc/verify-analytics-runtime.ts && npx tsx lib/firebase-firestore-poc/verify-public-content-runtime.ts'
```

운영 Firestore 연결에는 `FIREBASE_PROJECT_ID`와 Application Default Credentials가 필요하다. live Firestore에 대한 Admin SDK 접근, rules 배포, index 배포, App Hosting staging rollout을 확인했다. Production 도메인 cutover는 별도 승인 전까지 하지 않는다.

## 검증 경계

- 성공하면 11개 Prisma model의 source/target 전체 field digest가 일치하고, 두 implicit many-to-many relation은 `tagIds` 배열로 보존된다. Preview DB에 남아 있을 수 있는 기존 `Comment`와 `CommentReaction` table은 존재 여부와 row count를 확인하며, row가 있으면 검증을 실패시킨다.
- Emulator 결과는 server-side transaction을 검증했고, composite index는 Firebase project에 배포했다. Firebase App Hosting staging의 public pages와 Firestore-backed APIs도 rollout 후 HTTP 200으로 확인했다.
- Firestore document size, production workload read 수, billing usage는 Emulator로 확정할 수 없다. 현재 workload에서 운영 비용을 확정하려면 production 데이터의 크기 분석과 실제 쿼리 수 계측이 별도로 필요하다.

## 운영 데이터 snapshot 결과

운영 Neon `POSTGRES_URL_NON_POOLING`으로 select query만 실행해 Firebase Firestore 기본 database에 snapshot을 복사했다. secret은 파일이나 로그에 저장하지 않았다.

| collection           |    source/target 문서 수 |
| -------------------- | -----------------------: |
| Post                 |                       99 |
| Series               |                        7 |
| Book                 |                        0 |
| PostView             |                    2,107 |
| ReadingSession       |                      356 |
| Page                 |                        1 |
| Draft                |                       29 |
| CustomSnippet        |                        0 |
| Tag                  |                      288 |
| AIKnowledgePreset    |                        1 |
| AIKnowledgeReference |                        0 |
| uniqueKeys           |                      683 |
| postViewVisitors     | 운영 데이터 이관 후 기록 |
| uniqueVisitors       | 운영 데이터 이관 후 기록 |

11개 model의 전체 field digest가 모두 일치했고, 파생 집계 2개 collection도 digest를 검증했다. Post와 Draft tag link 439개와 113개는 배열 field로 보존됐다. 운영 DB에 `Comment`와 `CommentReaction` table은 없다.

운영 snapshot에서 `postViewVisitors` 1,791개와 `uniqueVisitors` 1,259개가 생성됐다. Post/Tag 등 model 문서, unique key, 파생 집계를 합친 Firestore 문서 수는 6,621개다.

ReadingSession update 검증에서는 `maxScrollDepth`의 최대값 유지, `readingTime` 누적, `completed`의 true 유지, `createdAt` 보존, `updatedAt` 갱신을 확인했다. Prisma `cuid()`는 DB default가 아니라 Prisma Client가 생성하는 ID다. Firestore runtime은 기존 record ID를 보존하고 새 ReadingSession ID는 `randomUUID()`로 생성한다. 현재 API는 ID를 opaque string으로만 사용하므로 동작은 유지되지만, 새 ID의 길이와 prefix는 Prisma CUID와 다르다.

## 비용 판단

Firestore Standard free quota는 database 하나당 저장 1 GiB, document read 50,000건/일, write 20,000건/일, delete 20,000건/일, outbound transfer 10 GiB/월이다. free quota는 project당 database 하나에 적용된다. [Firestore 가격 및 free quota](https://firebase.google.com/docs/firestore/pricing)

사용자가 예상한 월 10,000회 이하 방문과 이번 snapshot 규모라면 free quota 안에 머물 가능성이 높다. 다만 query별 read 수와 App Hosting ISR 동작을 붙여 계측하기 전에는 운영비가 항상 0원이라고 단정할 수 없다. 이번 Emulator 검증으로 발생한 Firestore 비용은 없다.
