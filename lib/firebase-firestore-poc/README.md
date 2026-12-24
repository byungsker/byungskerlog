# Firestore 이관 검증 PoC

이 PoC는 현재 Prisma/Neon 개발 DB의 데이터를 Firestore Emulator로 읽기 전용 복사한 뒤 각 model의 문서 수와 전체 field digest를 비교한다. 이어 관계 조회, 기본값, unique slug, view distinct 집계, reading session upsert, cascade delete를 Emulator에서 확인한다.

실제 Firebase Firestore database를 만들거나 쓰지 않는다. 기본 source는 `.env.local`의 개발 Neon endpoint다. 운영 Neon을 검증할 때는 `FIRESTORE_POC_SOURCE=production`과 운영 `DATABASE_URL`을 프로세스 환경으로 명시해야 한다. 두 모드 모두 허용된 Neon endpoint만 읽고, Emulator가 아닌 target은 차단한다. 연결 값은 로그나 파일에 출력하지 않는다.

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

`FIRESTORE_ANALYTICS_BACKEND=firestore`일 때 view 기록, 기간별 distinct visitor 조회, reading session upsert와 통계가 Firestore Admin SDK를 사용한다. `FIRESTORE_CONTENT_BACKEND=firestore`일 때 공개 post detail, relation, navigation, Open Graph 조회가 Firestore Admin SDK를 사용한다. 두 환경변수의 기본값 `prisma`는 기존 경로다.

공개 detail 페이지의 `revalidate = 3600`과 on-demand `revalidatePath` 설정은 유지한다. 이 단계도 앱 전체 DB 전환은 아니며, Post write와 다른 기능은 아직 Prisma/Neon을 사용한다. 두 backend flag는 Vercel에 설정하지 않았다.

Post, Series, Tag의 write 경로가 Firestore에 동기화되기 전에는 `FIRESTORE_CONTENT_BACKEND=firestore`를 운영 환경에 설정하면 안 된다. 현재는 Emulator 검증 전용이며, ISR 재생성 후에도 Firestore snapshot이 최신 Neon write를 반영하도록 만드는 단계는 아직 남아 있다.

Emulator를 실행하는 별도 terminal에서 아래 환경변수를 지정해 Next.js를 실행한다.

```bash
FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 \
FIREBASE_PROJECT_ID=demo-byungskerlog-firestore \
FIRESTORE_ANALYTICS_BACKEND=firestore \
FIRESTORE_CONTENT_BACKEND=firestore \
npm run dev
```

이 PoC의 full verification은 Emulator 안에서 snapshot, data checks, Next.js API handler checks를 순서대로 실행한다.

```bash
FIRESTORE_ANALYTICS_BACKEND=firestore \
FIRESTORE_CONTENT_BACKEND=firestore \
npx --yes firebase-tools@15.39.0 \
  --config lib/firebase-firestore-poc/firebase.json \
  --project demo-byungskerlog-firestore \
  emulators:exec --only firestore \
  'npx tsx lib/firebase-firestore-poc/verify-migration.ts && npx tsx lib/firebase-firestore-poc/verify-analytics-runtime.ts && npx tsx lib/firebase-firestore-poc/verify-public-content-runtime.ts'
```

운영 Firestore 연결에는 `FIREBASE_PROJECT_ID`와 Firebase Admin service account 환경변수(`FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY`) 또는 Application Default Credentials가 필요하다. 운영 DB가 아직 없고 이 PoC에서는 live Firestore 접근을 검증하지 않는다.

## 검증 경계

- 성공하면 11개 Prisma model의 source/target 전체 field digest가 일치하고, 두 implicit many-to-many relation은 `tagIds` 배열로 보존된다. Preview DB에 남아 있을 수 있는 기존 `Comment`와 `CommentReaction` table은 존재 여부와 row count를 확인하며, row가 있으면 검증을 실패시킨다.
- Emulator 결과는 실제 Firestore에서 필요한 composite index와 server-side transaction을 설계하는 근거다. 실제 Firebase 프로젝트 권한, production 데이터 cutover, 보안 규칙 배포, ISR revalidation은 검증하지 않는다.
- Firestore document size, production workload read 수, billing usage는 Emulator로 확정할 수 없다. 현재 workload에서 운영 비용을 확정하려면 production 데이터의 크기 분석과 실제 쿼리 수 계측이 별도로 필요하다.

## 운영 데이터 snapshot 결과

운영 Neon `POSTGRES_URL_NON_POOLING`을 read-only로 사용해 Firestore Emulator에 snapshot을 복사했다. secret은 파일이나 로그에 저장하지 않았다.

| collection           |    source/target 문서 수 |
| -------------------- | -----------------------: |
| Post                 |                       99 |
| Series               |                        7 |
| Book                 |                        0 |
| PostView             |                    2,106 |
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

운영 snapshot에서 `postViewVisitors` 1,790개와 `uniqueVisitors` 1,258개가 생성됐다. Post/Tag 등 model 문서, unique key, 파생 집계를 합친 Emulator 문서 수는 6,618개다.

ReadingSession update 검증에서는 `maxScrollDepth`의 최대값 유지, `readingTime` 누적, `completed`의 true 유지, `createdAt` 보존, `updatedAt` 갱신을 확인했다. Prisma `cuid()`는 DB default가 아니라 Prisma Client가 생성하는 ID다. Firestore runtime은 기존 record ID를 보존하고 새 ReadingSession ID는 `randomUUID()`로 생성한다. 현재 API는 ID를 opaque string으로만 사용하므로 동작은 유지되지만, 새 ID의 길이와 prefix는 Prisma CUID와 다르다.

## 비용 판단

Firestore Standard free quota는 database 하나당 저장 1 GiB, document read 50,000건/일, write 20,000건/일, delete 20,000건/일, outbound transfer 10 GiB/월이다. free quota는 project당 database 하나에 적용된다. [Firestore 가격 및 free quota](https://firebase.google.com/docs/firestore/pricing)

사용자가 예상한 월 10,000회 이하 방문과 이번 snapshot 규모라면 free quota 안에 머물 가능성이 높다. 다만 query별 read 수와 Vercel ISR 동작을 붙여 계측하기 전에는 운영비가 항상 0원이라고 단정할 수 없다. 이번 Emulator 검증으로 발생한 Firestore 비용은 없다.
