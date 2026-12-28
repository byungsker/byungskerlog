# 개발 환경 설정

## 서비스 구성

| 기능 | 서비스 | 현재 검증 환경 |
| --- | --- | --- |
| Next.js 앱과 ISR | Firebase App Hosting | `byungskerlog-staging` (`asia-east1`) |
| 데이터 | Cloud Firestore Standard | 기본 database (`asia-east1`) |
| 관리자 로그인 | Firebase Authentication | Google provider |
| 이미지 업로드 | Firebase Storage | `byungskerlog-sql-connect-poc.firebasestorage.app` |

Firebase 환경은 마이그레이션 검증용 staging입니다. App Hosting 사용을 위해 billing account가 연결되어 있습니다. 2026-12-28에 [eb87360](https://github.com/byungsker/byungskerlog/commit/eb87360bdd5e58727f5b7a1ec742194fe5a514f9)을 rollout했고 revision `byungskerlog-staging-build-2026-12-28-008`가 100% 트래픽을 받습니다. 공개 페이지, 주요 Firestore API, sitemap, robots.txt, ISR, Google 관리자 로그인, session cookie와 App Hosting에 등록한 OpenAI secret을 사용한 SNS 변환을 검증했습니다. Vercel 운영 API와 공개 게시물 98개의 ID, 내용, 태그, 수정시각도 Firebase Storage URL 변환을 반영해 대조했습니다. 운영 도메인과 기존 Vercel production은 전환하지 않았습니다.

## 로컬 환경 변수

`.env.example`을 복사해 `.env.local`을 만들고 Firebase Web app 설정을 입력합니다. `.env.local`은 Git에 추가하지 않습니다.

- `NEXT_PUBLIC_FIREBASE_API_KEY`
- `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN`
- `NEXT_PUBLIC_FIREBASE_PROJECT_ID`
- `NEXT_PUBLIC_FIREBASE_APP_ID`
- `NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET`
- `FIREBASE_PROJECT_ID`
- `NEXT_PUBLIC_SITE_URL`

Firebase Web 설정값은 클라이언트에서 쓰는 공개 설정입니다. 서비스 계정 private key나 database credential은 `.env.example`, 소스 코드, Git에 넣지 않습니다.

## Firebase Admin SDK 권한

로컬 서버의 Firestore, Authentication, Storage 접근은 Application Default Credentials를 사용합니다. 현재 ADC 계정에 Firebase 프로젝트의 필요한 권한이 있어야 합니다. App Hosting은 backend runtime service account를 사용하며, 서비스 계정 key 파일을 저장소에 추가하지 않습니다.

## 개발 및 빌드

```bash
npm ci
npm run dev
npm run build
```

개발 서버는 `http://localhost:3002`에서 열립니다. 앱의 데이터 access는 `lib/firebase/`의 Firebase Admin SDK wrapper를 사용합니다. 로컬 Firebase Admin 권한 오류는 App Hosting runtime 권한과 별도로 확인합니다.

## 과거 DB 이관 도구

`lib/firebase-firestore-poc/`은 Neon에서 Firestore로 옮길 때 사용한 snapshot 및 read-only 검증 도구를 보존합니다. 이 도구는 로컬 이관 감사용이며, 앱 runtime이나 App Hosting build에서 실행하지 않습니다. 더는 Neon 연결 문자열을 App Hosting 환경 변수로 설정하지 않습니다.
