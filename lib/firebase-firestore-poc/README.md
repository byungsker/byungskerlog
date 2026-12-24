# Firestore 이관 검증 PoC

> **이관 기록:** 아래 내용은 Neon에서 Firestore로 전환할 때 수행한 POC 단계와 당시 dual-write 설정을 기록합니다. 현재 앱 runtime과 App Hosting build는 Firestore를 사용하며, 이 문서의 당시 backend 기본값 설명은 현행 설정이 아닙니다.

이 PoC는 Prisma/Neon 데이터를 Firestore Emulator에서 검증하고, 승인된 Firebase staging project로 Production snapshot을 한 번 복사할 수 있다. Emulator 검증에서는 각 model의 문서 수와 전체 field digest를 비교한 뒤 관계 조회, 기본값, unique slug, view distinct 집계, reading session upsert, cascade delete를 확인한다.

Emulator 검증 경로는 실제 Firebase Firestore에 쓰지 않는다. 기본 source는 `.env.local`의 개발 Neon endpoint다. 운영 Neon을 Emulator에서 검증할 때는 `FIRESTORE_POC_SOURCE=production`과 운영 `DATABASE_URL`을 프로세스 환경으로 명시해야 한다. 두 모드 모두 허용된 Neon endpoint만 읽고, 연결 값은 로그나 파일에 출력하지 않는다.

## Production snapshot을 staging Firestore로 복사

`migrate-production-to-firestore.ts`는 Production Neon에서 Prisma model을 읽어 `byungskerlog-sql-connect-poc` project의 기본 Firestore database에 한 번 복사한다. 이 과정은 Neon에 select query만 보내며, live Firestore가 비어 있지 않거나 Emulator 환경이면 실행을 거부한다. 복사 후 model별 문서 수와 source/target digest, tag 관계, unique key mapping을 다시 확인한다.

실행 환경에 아래 변수를 프로세스 범위로만 설정해야 한다. `DATABASE_URL`에는 Vercel Production 환경의 직접 연결 URL을 사용하고, 값은 파일·명령 기록·로그에 저장하지 않는다.

- `DATABASE_URL`: Vercel Production의 direct Neon connection string
- `FIRESTORE_PROJECT_ID`: `byungskerlog-sql-connect-poc`
- `FIRESTORE_LIVE_MIGRATION_CONFIRM`: `copy-production-neon-to-firestore`
- `FIRESTORE_EMULATOR_HOST`: 설정하지 않음

```bash
npx tsx lib/firebase-firestore-poc/migrate-production-to-firestore.ts
```

전체 이관을 반복해야 하면 Firestore 문서를 임의로 덮어쓰지 말고 먼저 대상 database 상태를 조사한다. 이 스크립트는 기존 문서와 병합하거나 삭제하지 않는다.

이 스크립트를 Firebase project `byungskerlog-sql-connect-poc`의 `asia-east1` 기본 database에서 실행해 Production snapshot을 실제 Firestore로 복사하고 전체 digest를 대조했다. App Hosting backend는 별도 rollout 준비 단계이며, 현재 남아 있는 Prisma API와 목록 조회를 위해 `apphosting.yaml`은 개발 Neon용 Secret Manager secret `byungskerlog-staging-neon-dev`를 참조한다. App Hosting에는 Production Neon credential을 사용하지 않는다.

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

기본 검증에는 `.env.local`의 개발 `DATABASE_URL`이 사용되며 Neon에는 select query만 실행한다. 운영 검증은 `FIRESTORE_POC_SOURCE=production`과 운영 `DATABASE_URL`을 별도로 프로세스 환경에 전달한다.

## 문서 model

- `posts/{id}`에는 Post scalar field와 `tagIds` 배열을 저장한다. `seriesId`, `bookId`, `linkedShortPostId`는 scalar reference로 유지한다.
- `drafts/{id}`도 `tagIds` 배열을 사용한다. Tag 조회는 `array-contains` query로 수행한다.
- `series`, `books`, `tags`, `pages`, `customSnippets`, `aiKnowledgePresets`는 root collection에 저장한다. `AIKnowledgeReference`는 해당 preset의 `references` subcollection으로 옮긴다.
- `postViews`와 `readingSessions`는 top-level event collection을 유지해 기간 조건 query를 지원한다. compound unique `(postId, sessionId)`는 deterministic document path로 보장한다.
- `postViewVisitors`와 `uniqueVisitors`는 이벤트에서 계산한 집계 collection이다. identity 원문은 집계 문서에 저장하지 않고 SHA-256 기반 document ID만 사용한다. 이벤트 추가는 view event와 두 집계 문서를 transaction으로 함께 갱신하고, post 삭제는 per-post 및 전역 집계를 함께 조정한다.
- Post/Tag/Series/Book/Page의 unique key는 `uniqueKeys` collection에 예약한다. Firestore 자체에는 SQL unique constraint나 foreign key가 없으므로 관련 write/delete는 server transaction 또는 cascade routine에서 보장해야 한다.
- PostgreSQL `COUNT(DISTINCT visitor)` 및 `GROUP BY`는 Firestore query로 그대로 옮길 수 없다. distinct visitor는 migration 중 rollup으로 만들고, 새 이벤트마다 transaction에서 갱신한다. runtime은 Firestore aggregation query와 reading session 문서 집계로 같은 API 값을 만든다.

## 분석 API Emulator 연결

`FIRESTORE_ANALYTICS_BACKEND=firestore`일 때 view 기록, 기간별 distinct visitor 조회, reading session upsert와 통계가 Firestore Admin SDK를 사용한다. `FIRESTORE_CONTENT_BACKEND=firestore`일 때 공개 post detail, relation, navigation, Open Graph 조회가 Firestore Admin SDK를 사용한다. `FIRESTORE_CONTENT_SYNC_ENABLED=true`일 때 Post API와 Series API가 Prisma/Neon write 뒤에 Post, Series, Tag 문서와 `uniqueKeys`를 Firestore에 동기화한다. 두 backend flag의 기본값은 `prisma`이고 동기화 기본값은 `false`다.

공개 detail 페이지의 `revalidate = 3600`과 on-demand `revalidatePath` 설정은 유지한다. 이 단계도 앱 전체 DB 전환은 아니며, Post write와 다른 기능은 아직 Prisma/Neon을 사용한다. 두 backend flag는 Vercel에 설정하지 않았다.

Post, Series, Tag write 동기화는 `FIRESTORE_CONTENT_SYNC_ENABLED=true`로 명시적으로 켠 경우에만 동작한다. Firestore를 공개 read backend로 설정할 때 동기화 flag도 켜져 있지 않으면 runtime 설정 오류가 발생한다. sync write가 실패하면 SQL write는 이미 반영됐을 수 있으므로, 해당 변경을 다시 sync하거나 전체 snapshot으로 복구해야 한다. 이 방식은 현재 단계의 이중 쓰기이며, Firestore를 유일한 write 원본으로 바꾸는 cutover를 뜻하지 않는다.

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

운영 Firestore 연결에는 `FIREBASE_PROJECT_ID`와 Firebase Admin service account 환경변수(`FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY`) 또는 Application Default Credentials가 필요하다. live Firestore에 대한 Admin SDK 접근, rules 배포, index 배포는 완료했다. App Hosting rollout과 앱의 전체 DB cutover는 별도 단계다.

## 검증 경계

- 성공하면 11개 Prisma model의 source/target 전체 field digest가 일치하고, 두 implicit many-to-many relation은 `tagIds` 배열로 보존된다. Preview DB에 남아 있을 수 있는 기존 `Comment`와 `CommentReaction` table은 존재 여부와 row count를 확인하며, row가 있으면 검증을 실패시킨다.
- Emulator 결과는 server-side transaction을 검증했고, composite index는 Firebase project에 배포했다. App Hosting의 실제 ISR 동작은 backend rollout 후 검증해야 한다.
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

사용자가 예상한 월 10,000회 이하 방문과 이번 snapshot 규모라면 free quota 안에 머물 가능성이 높다. 다만 query별 read 수와 Vercel ISR 동작을 붙여 계측하기 전에는 운영비가 항상 0원이라고 단정할 수 없다. 이번 Emulator 검증으로 발생한 Firestore 비용은 없다.
