# 병스커로그

Next.js 16 App Router로 만든 개인 블로그입니다. 앱의 인증, 게시물과 운영 데이터, 이미지 저장은 Firebase를 사용합니다.

## 기술 구성

- 웹 앱과 ISR: Next.js
- 호스팅: Firebase App Hosting
- 데이터베이스: Cloud Firestore Standard (`asia-east1`)
- 관리자 인증: Firebase Authentication Google 로그인과 서버 세션 쿠키
- 이미지: Firebase Storage

현재 Firebase App Hosting backend는 [마이그레이션 검증용 staging](https://byungskerlog-staging--byungskerlog-sql-connect-poc.asia-east1.hosted.app)입니다. 2026-12-28에 [eb87360](https://github.com/byungsker/byungskerlog/commit/eb87360bdd5e58727f5b7a1ec742194fe5a514f9)을 rollout해 Cloud Run revision `byungskerlog-staging-build-2026-12-28-008`가 100% 트래픽을 처리합니다. 공개 페이지, 주요 Firestore API, sitemap, robots.txt, ISR, Google 관리자 로그인, 세션 쿠키와 OpenAI 기반 SNS 변환을 staging에서 확인했습니다. Vercel 운영 API와 공개 게시물 98개의 데이터를 대조했고, Firebase Storage URL 변환을 반영하면 ID·본문·태그·수정시각이 일치합니다. 운영 도메인과 기존 Vercel production은 rollback 대상으로 유지하며, `main` 병합과 운영 도메인 전환은 아직 하지 않았습니다.

## 로컬 개발

1. `.env.example`을 참고해 로컬 전용 `.env.local`에 Firebase Web 설정과 `FIREBASE_PROJECT_ID`를 설정합니다.
2. Firebase Admin SDK를 사용할 로컬 계정에는 대상 Firebase 프로젝트 접근 권한이 있어야 합니다. Admin SDK는 Application Default Credentials를 사용합니다.
3. 의존성을 설치하고 개발 서버를 실행합니다.

```bash
npm ci
npm run dev
```

기본 로컬 주소는 `http://localhost:3002`입니다.

## 검증 명령

```bash
npm run test:run
npx tsc --noEmit
npm run build
```

Neon source를 읽는 기존 snapshot 및 이관 감사 도구는 `lib/firebase-firestore-poc/`에 보관합니다. 앱 runtime과 App Hosting build에는 Neon 연결 문자열을 설정하지 않으며, 새 앱 동작은 Firebase Authentication, Firestore와 Storage를 사용합니다.
