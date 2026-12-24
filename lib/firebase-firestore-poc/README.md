# Firestore 이관 검증 PoC

이 PoC는 현재 Prisma/Neon 개발 DB의 데이터를 Firestore Emulator로 읽기 전용 복사한 뒤 각 model의 문서 수와 전체 field digest를 비교한다. 이어 관계 조회, 기본값, unique slug, view distinct 집계, reading session upsert, cascade delete를 Emulator에서 확인한다.

실제 Firebase Firestore database를 만들거나 쓰지 않는다. source는 `.env.local`의 개발 Neon endpoint만 허용하고, production endpoint와 Emulator가 아닌 target은 실행 단계에서 차단한다. `.env.local` 값은 로그에 출력하지 않는다.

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

검증 전에 `.env.local`에 `DATABASE_URL`이 있어야 한다. 이 명령은 해당 개발 Neon DB에서 select query만 실행한다.

## 문서 model

- `posts/{id}`에는 Post scalar field와 `tagIds` 배열을 저장한다. `seriesId`, `bookId`, `linkedShortPostId`는 scalar reference로 유지한다.
- `drafts/{id}`도 `tagIds` 배열을 사용한다. Tag 조회는 `array-contains` query로 수행한다.
- `series`, `books`, `tags`, `pages`, `customSnippets`, `aiKnowledgePresets`는 root collection에 저장한다. `AIKnowledgeReference`는 해당 preset의 `references` subcollection으로 옮긴다.
- `postViews`와 `readingSessions`는 top-level event collection을 유지해 기간 조건 query를 지원한다. compound unique `(postId, sessionId)`는 deterministic document path로 보장한다.
- Post/Tag/Series/Book/Page의 unique key는 `uniqueKeys` collection에 예약한다. Firestore 자체에는 SQL unique constraint나 foreign key가 없으므로 관련 write/delete는 server transaction 또는 cascade routine에서 보장해야 한다.
- PostgreSQL `COUNT(DISTINCT visitor)` 및 `GROUP BY`는 Firestore query로 그대로 옮길 수 없다. 이 PoC는 동일한 distinct 결과를 event 문서를 읽어 server code에서 dedupe하고, reading session 통계를 query 결과에서 계산한다. 이 방식의 read 수는 기간 내 event/session 문서 수에 비례한다.

## 검증 경계

- 성공하면 11개 Prisma model의 source/target 전체 field digest가 일치하고, 두 implicit many-to-many relation은 `tagIds` 배열로 보존된다. Preview DB에 남아 있을 수 있는 기존 `Comment`와 `CommentReaction` table은 존재 여부와 row count를 확인하며, row가 있으면 검증을 실패시킨다.
- Emulator 결과는 실제 Firestore에서 필요한 composite index와 server-side transaction을 설계하는 근거다. 실제 Firebase 프로젝트 권한, production 데이터 cutover, 보안 규칙 배포, ISR revalidation은 검증하지 않는다.
- Firestore document size, production workload read 수, billing usage는 Emulator로 확정할 수 없다. 현재 workload에서 운영 비용을 확정하려면 production 데이터의 크기 분석과 실제 쿼리 수 계측이 별도로 필요하다.
