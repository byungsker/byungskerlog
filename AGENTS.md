# AGENTS.md

Instructions for AI coding agents working in this repository.

## Project Overview

Next.js 16 personal blog with Firebase Authentication and Firestore migration in progress, TipTap editor, deployed on Firebase App Hosting staging.

## Git Delivery Policy

- 제품 변경의 delivery unit은 `web`이다.
- 보호된 운영 및 PR base branch는 `main`이다.
- 작업 branch는 Conventional Commit type과 scope를 사용해
  `<type>(<scope>)/web/<issue>` 형식으로 만든다. 예: `feat(firebase-firestore)/web/content-migration`.
- 신규 작업과 PR은 `main`을 대상으로 한다.
- 현재 운영은 기존 Vercel에 남아 있고 Firebase App Hosting backend는 staging이다.
- 마이그레이션 완료 후 Production 반영은 검증된 PR과 Preview를 거쳐 `main`에 병합한 뒤,
  같은 검증 commit을 Firebase App Hosting에 배포한다. cutover 전까지 기존 Vercel 배포를 rollback 대상으로 보존한다.

## Firebase Runtime (CRITICAL)

앱 데이터, 관리자 인증, 이미지 업로드는 Firebase를 사용합니다. 현재 검증 project는 `byungskerlog-sql-connect-poc`이며 Firestore Standard와 Storage bucket은 `asia-east1`에 있습니다. App Hosting backend `byungskerlog-staging`은 migration staging입니다.

### Runtime 접근 경계

- 앱의 서버 측 데이터 접근은 `lib/firebase/`의 Firebase Admin SDK wrapper를 사용합니다.
- App Hosting Admin SDK는 backend runtime service account의 Application Default Credentials를 사용합니다.
- 앱 runtime과 App Hosting build에는 `DATABASE_URL`, Neon secret, Prisma generate를 요구하지 않습니다.
- `prisma/schema.prisma`와 `lib/firebase-firestore-poc/`는 과거 Neon → Firestore 이관의 source snapshot 및 감사 도구입니다. 새 앱 기능에서 Prisma를 사용하거나 Neon에 쓰지 않습니다.
- 이관 도구를 다시 실행할 때는 작업 범위와 source/target을 확인하고, 운영 Neon은 명시적인 read-only 검증에서만 접근합니다.

### 로컬 환경

`.env.local`에는 Firebase Web app 공개 설정과 `FIREBASE_PROJECT_ID`를 둘 수 있습니다. Admin SDK는 권한이 있는 로컬 Application Default Credentials를 사용합니다. 서비스 계정 key를 파일에 저장하거나 Git에 추가하지 않습니다.

### 주요 명령

```bash
npm ci
npm run dev
npm run build
npm run test:run
npx tsc --noEmit
```

Firestore Security Rules와 Storage Rules는 `firebase.json`에서 지정된 rules 파일을 기준으로 관리합니다. 규칙을 바꿀 때는 emulator 검증 뒤 대상 Firebase project에 배포합니다.

## Code Style Guidelines

### Formatting (Prettier)

- Semicolons required, double quotes, 2-space tabs
- Trailing comma: ES5, print width: 120, arrow parens: always, LF endings

### Imports

```typescript
// 1. External packages → 2. @/ alias → 3. Relative
import { useQuery } from "@tanstack/react-query";
import { apiClient } from "@/lib/api/client";
import type { Post } from "@/lib/types/post";
import { createWrapper } from "../test-utils";
```

### TypeScript

- Strict mode, use `interface` for objects, `type` for unions
- Use `type` imports for type-only imports

### Naming Conventions

| Item             | Convention      | Example                          |
| ---------------- | --------------- | -------------------------------- |
| Components       | PascalCase      | `PostDetail`, `MarkdownRenderer` |
| Component Files  | PascalCase      | `PostDetail.tsx`, `Header.tsx`   |
| Hooks            | camelCase, use- | `usePost`, `useDraftMutations`   |
| Hook Files       | camelCase       | `usePost.ts`, `useDrafts.ts`     |
| Other Files      | kebab-case      | `post-data.ts`, `api-client.ts`  |
| Constants        | SCREAMING_SNAKE | `ErrorCode.NOT_FOUND`            |
| Types/Interfaces | PascalCase      | `Post`, `ApiErrorResponse`       |
| Query keys       | nested object   | `queryKeys.posts.detail(slug)`   |

### Tailwind CSS

First class name describes the DOM element's purpose:

```tsx
<div className="post-detail-layout relative py-12">  // Good
<div className="relative py-12">                      // Bad
```

Use semantic HTML tags (`article`, `section`, `nav`, `header`, `footer`).

### Error Handling

Server-side (API routes):

```typescript
import { ApiError, handleApiError } from "@/lib/api/errors";
throw ApiError.notFound("Post");
throw ApiError.validationError("Title is required");
return handleApiError(error, "Failed to fetch post");
```

Client-side:

```typescript
import { ClientApiError } from "@/lib/api/client";
if (error instanceof ClientApiError) {
  if (error.code === "NOT_FOUND") {
    /* handle */
  }
}
```

### React Query Patterns

```typescript
export function usePost(id: string, options: UsePostOptions = {}) {
  return useQuery({
    queryKey: queryKeys.posts.detailById(id),
    queryFn: () => apiClient.get<Post>(`/api/posts/${id}`),
    staleTime: Infinity,
    enabled: !!id && options.enabled !== false,
  });
}
```

### Component Structure

- Hooks first, early returns, main render last
- Define props interface above component
- Add `"use client"` directive for client components

## Testing Guidelines

### Test Patterns

- Use `vitest`, `@testing-library/react`, `msw` for mocking
- Test descriptions in Korean, function names in English
- Test loading/success/error states for hooks
- Test success/failure cases for API client
- Use `renderHook` with `createWrapper()` for React Query hooks

### API Route Tests (WHEN TO RUN)

다음 API를 수정/리팩토링/버그수정할 때 **반드시** 테스트 실행:

| API                         | 테스트 파일                      | 실행 명령                                          |
| --------------------------- | -------------------------------- | -------------------------------------------------- |
| `app/api/posts/route.ts`    | `__tests__/api/posts.test.ts`    | `npm test -- --run __tests__/api/posts.test.ts`    |
| `app/api/comments/route.ts` | `__tests__/api/comments.test.ts` | `npm test -- --run __tests__/api/comments.test.ts` |
| `app/api/drafts/route.ts`   | `__tests__/api/drafts.test.ts`   | `npm test -- --run __tests__/api/drafts.test.ts`   |
| `app/api/series/route.ts`   | `__tests__/api/series.test.ts`   | `npm test -- --run __tests__/api/series.test.ts`   |

**작업 흐름:**

1. API 코드 수정 전: `npm test -- --run __tests__/api/해당파일.test.ts` (기존 동작 확인)
2. API 코드 수정 후: 같은 명령 재실행 (기존 동작 유지 확인)
3. PR 전: `npm test` (전체 테스트)

**테스트 실패 시:**

- API 로직 버그 → API 코드 수정
- 테스트 코드가 잘못됨 (outdated, 잘못된 기대값) → 테스트 코드 수정
- 새 기능 추가로 기존 동작 변경 → 테스트 코드 업데이트

**테스트 커버리지가 없는 API 수정 시:**

- 테스트 추가 필수 아님 (선택)
- 단, 버그 수정 시에는 재발 방지용 테스트 추가 권장

## Git Conventions

- Use English conventional commits with Korean bullets
- Create work branches as `<type>(<scope>)/web/<issue>` and open PRs to `main`
- Push only when work chunk is complete, use "Merge Pull Request" (not squash)

## Key Paths

| Path                   | Purpose                        |
| ---------------------- | ------------------------------ |
| `app/`                 | Next.js App Router pages & API |
| `components/`          | React components               |
| `hooks/`               | Custom React hooks             |
| `lib/`                 | Utilities, types, API client   |
| `lib/firebase/`        | Firebase Admin SDK wrappers    |
| `prisma/schema.prisma` | 과거 Neon schema snapshot      |
| `__tests__/`           | Test files                     |

## Important Conventions

- Firestore access uses Firebase Admin SDK wrappers from `@/lib/firebase/`
- Path alias: `@/*` maps to project root
- Client components need `"use client"` directive
- Use `cn()` for conditional Tailwind classes
- Toast notifications via Sonner
- State management via React Query (no Redux/Zustand)
