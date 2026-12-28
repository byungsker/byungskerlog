# 병스커로그

Next.js 16 App Router로 만든 개인 블로그입니다. 앱의 인증, 게시물과 운영 데이터, 이미지 저장은 Firebase를 사용합니다.

## 기술 구성

- 웹 앱과 ISR: Next.js
- 호스팅: Firebase App Hosting
- 데이터베이스: Cloud Firestore Standard (`asia-east1`)
- 관리자 인증: Firebase Authentication Google 로그인과 서버 세션 쿠키
- 이미지: Firebase Storage

현재 Firebase App Hosting backend는 [마이그레이션 검증용 staging](https://byungskerlog-staging--byungskerlog-sql-connect-poc.asia-east1.hosted.app)입니다. 2026-12-28에 최신 commit의 rollout은 성공했지만, App Hosting URL이 HTTP 503을 반환해 현재 페이지/API/ISR의 end-to-end 검증은 막혀 있습니다. 운영 도메인 전환과 `main` 병합은 아직 진행하지 않았습니다.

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

기존 Neon 데이터베이스를 읽어 Firestore로 이관하는 보조 검증 도구는 `lib/firebase-firestore-poc/`에 있습니다. 앱 런타임과 App Hosting build는 Neon 연결을 사용하지 않습니다.
