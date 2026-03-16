# Interview Reference — Task Management System

This is my working reference for the interview. It documents every piece of the codebase so I can quickly explain and implement any asked feature.

---

## Table of Contents
1. [System Architecture](#1-system-architecture)
2. [Auth Service — Complete Reference](#2-auth-service)
3. [Task Service — Complete Reference](#3-task-service)
4. [Frontend — Complete Reference](#4-frontend)
5. [Database Schema](#5-database-schema)
6. [API Endpoints Quick Reference](#6-api-endpoints)
7. [Key Code Patterns](#7-key-code-patterns)
8. [How to Explain Each Feature](#8-how-to-explain-each-feature)

---

## 1. System Architecture

```
React Frontend (Vite, port 3000)
       |
       |--- /api/auth, /api/users  ---> Auth Service (Spring Boot, port 8081)  --> auth_db (Postgres port 5432)
       |--- /api/projects, /api/tasks -> Task Service (Spring Boot, port 8082) --> task_db (Postgres port 5433)
```

**Key design decisions:**
- **Two separate databases** — `auth_db` for users/refresh tokens, `task_db` for projects/tasks/comments. No FK across DBs.
- **JWT shared secret** — Both services use the same `jwt.secret`. Task service only **validates** JWTs; Auth service **issues** them.
- **No HTTP call between services at request time** — Task service reads `sub` (userId) directly from the JWT.
- **User identity in task_db** — stored as a raw `Long userId`, not a foreign key to auth_db.

---

## 2. Auth Service

### Package: `com.taskmgmt.auth`
Port: **8081**

### 2.1 Entities

#### `User` — table `users`
```
id (PK, auto)
name (varchar 100, not null)
email (varchar 255, unique, not null)
passwordHash (varchar 255, not null)   ← BCrypt
createdAt (timestamp, not null)
```

#### `RefreshToken` — table `refresh_tokens`
```
id (PK, auto)
userId (long, not null)               ← raw FK to users.id
tokenHash (varchar 512, unique)       ← SHA-256 of the raw JWT string
expiresAt (timestamp)
createdAt (timestamp)
```

### 2.2 DTOs (all records)

| DTO | Fields |
|-----|--------|
| `RegisterRequest` | `name`, `email`, `password` (validated with @NotBlank, @Email, @Size) |
| `LoginRequest` | `email`, `password` |
| `RefreshRequest` | `refreshToken` |
| `AuthResponse` | `accessToken`, `refreshToken`, `type="Bearer"`, `expiresIn`, `user: UserDto` |
| `UserDto` | `id`, `name`, `email`, `createdAt` — **no passwordHash** |

### 2.3 Controllers

#### `AuthController` — `/api/auth` (PUBLIC — no JWT needed)
- `POST /api/auth/register` → calls `authService.register()` → returns `AuthResponse`
- `POST /api/auth/login` → calls `authService.login()` → returns `AuthResponse`
- `POST /api/auth/refresh` → calls `authService.refresh(refreshToken)` → returns `AuthResponse`

#### `UserController` — `/api/users` (PROTECTED — JWT required)
- `GET /api/users/me` → returns `UserDto` of the caller (reads `userId` from `Authentication.getPrincipal()`)
- `GET /api/users` → returns `List<UserDto>` of all users (used for assignee dropdown)
- `GET /api/users/{id}` → returns one `UserDto`

### 2.4 Service — `AuthService`

**register:**
1. Check email not already used (`userRepository.existsByEmail`)
2. Create `User`, hash password with BCrypt
3. Generate access token + refresh token via `JwtUtil`
4. Save refresh token (as SHA-256 hash) in `refresh_tokens`
5. Return `AuthResponse`

**login:**
1. Find user by email; verify password with BCrypt
2. Delete all existing refresh tokens for user (single active session)
3. Generate new access + refresh tokens
4. Save new refresh token hash
5. Return `AuthResponse`

**refresh:**
1. Validate JWT signature + expiry (`jwtUtil.validateToken`)
2. Hash the incoming token and look it up in DB
3. If not found → **Reuse Detection** → delete ALL sessions for that userId → throw `TokenExpiredException`
4. Check DB expiry; if expired → delete + throw
5. Issue new access token
6. **Midpoint rotation**: if token is past halfway through its lifetime → issue new refresh token + swap DB record; otherwise return same token unchanged
7. Return `AuthResponse`

### 2.5 Security

**`JwtUtil`** (auth-service version — issues AND validates):
- `generateAccessToken(userId, email)` → 15 min JWT with `sub=userId`, claim `email`
- `generateRefreshToken(userId, email)` → 7 day JWT
- `rotateRefreshToken(old, userId, email)` → returns same token if `remaining > total/2`; new token otherwise
- `validateToken(token)` → boolean (catches any `JwtException`)
- `getUserIdFromToken(token)` → parses `sub` claim as Long
- `extractEmail(token)` → reads `email` claim

**`JwtAuthFilter`** (extends `OncePerRequestFilter`):
- Skips `/api/auth/register`, `/api/auth/login`, `/api/auth/refresh` (public)
- Extracts `Bearer <token>` from `Authorization` header
- If valid → sets `UsernamePasswordAuthenticationToken(userId, null, [])` into `SecurityContextHolder`
- Principal = `userId` (Long)

**`SecurityConfig`**:
- STATELESS sessions
- Public: `/api/auth/register`, `/api/auth/login`, `/api/auth/refresh`, `/actuator/health`
- All others: authenticated
- CORS: `http://localhost:3000` allowed

### 2.6 application.yml (auth-service)
```yaml
server.port: 8081
spring.datasource.url: jdbc:postgresql://localhost:5432/auth_db
spring.datasource.username: auth_user  (password: auth_secret)
jwt.secret: task-management-jwt-secret-key-min-256-bits-for-hs256-algorithm
jwt.access-expiration-ms: 90000       (15 min = 900000; this is set to 90s in dev)
jwt.refresh-expiration-ms: 604800000  (7 days)
```

---

## 3. Task Service

### Package: `com.taskmgmt.task`
Port: **8082**

### 3.1 Entities

#### `Project` — table `projects`
```
id (PK, auto)
name (varchar 200, not null)
description (varchar 1000)
createdById (long, not null)     ← userId from auth JWT (not FK)
createdAt (timestamp)
tasks: List<Task>                ← OneToMany, cascade ALL
```

#### `ProjectMember` — table `project_members`
```
id (PK, auto)
projectId (long)
userId (long)                    ← userId from JWT
role (enum: OWNER | MEMBER)
joinedAt (timestamp)
UNIQUE(projectId, userId)
```

#### `Task` — table `tasks`
```
id (PK, auto)
title (varchar 300, not null)
description (varchar 2000)
status (enum: TODO | IN_PROGRESS | IN_REVIEW | DONE) default=TODO
priority (enum: LOW | MEDIUM | HIGH | URGENT) default=MEDIUM
project (ManyToOne → Project, FK=project_id)
createdById (long)
assigneeId (long, nullable)
createdAt (timestamp)
updatedAt (timestamp)
comments: List<Comment>          ← OneToMany, cascade ALL
```

#### `Comment` — table `comments`
```
id (PK, auto)
content (varchar 2000, not null)
task (ManyToOne → Task, FK=task_id)
authorId (long)
createdAt (timestamp)
```

#### `TaskAssignmentAudit` — table `task_assignment_audit`
```
id (PK, auto)
taskId (long)
assigneeId (long)
assignedById (long)
assignedAt (timestamp)
unassignedAt (timestamp, nullable)   ← null while still active
```

#### Enums
- `TaskStatus`: `TODO`, `IN_PROGRESS`, `IN_REVIEW`, `DONE`
- `Priority`: `LOW`, `MEDIUM`, `HIGH`, `URGENT`
- `MemberRole`: `OWNER`, `MEMBER`

### 3.2 DTOs

| DTO | Fields |
|-----|--------|
| `ProjectDto` | `id`, `name`, `description`, `createdById`, `createdAt` |
| `CreateProjectRequest` | `name` (@NotBlank, @Size(max=200)), `description` |
| `TaskDto` | `id`, `title`, `description`, `status`, `priority`, `projectId`, `createdById`, `assigneeId`, `createdAt`, `updatedAt` |
| `CreateTaskRequest` | `title` (@NotNull, @Size(max=300)), `description`, `status`, `priority`, `assigneeId` |
| `UpdateTaskRequest` | `title`, `description`, `status`, `priority`, `assigneeId`, `unassign` (Boolean) |
| `CommentDto` | `id`, `content`, `authorId`, `taskId`, `createdAt` |
| `CreateCommentRequest` | `content` |
| `ProjectMemberDto` | `userId`, `role`, `joinedAt` |
| `AddMemberRequest` | `userId` (@NotNull) |
| `TaskAssignmentAuditDto` | `id`, `taskId`, `assigneeId`, `assignedById`, `assignedAt`, `unassignedAt` |

### 3.3 Controllers

#### `ProjectController` — `/api/projects` (all PROTECTED)
- `GET /api/projects` → list projects current user is member of
- `GET /api/projects/{id}` → get one project (membership required)
- `POST /api/projects` → create project (caller auto-added as OWNER)
- `PUT /api/projects/{id}` → update name/description (OWNER only)
- `DELETE /api/projects/{id}` → delete project + all tasks (OWNER only)
- `GET /api/projects/{id}/members` → list members (member required)
- `POST /api/projects/{id}/members` → add member (OWNER only)
- `DELETE /api/projects/{id}/members/{userId}` → remove member (OWNER only)

#### `TaskController` — `/api` (all PROTECTED)
- `GET /api/projects/{projectId}/tasks?page=0&size=20[&status=&priority=]` → paginated task list
- `GET /api/tasks/{id}` → single task (no comments)
- `POST /api/projects/{projectId}/tasks` → create task
- `PUT /api/tasks/{id}` → partial update (title/desc/status/priority/assignee/unassign)
- `DELETE /api/tasks/{id}` → delete task
- `GET /api/tasks/{id}/audit` → assignment history

#### `CommentController` — `/api/tasks` (all PROTECTED)
- `GET /api/tasks/{taskId}/comments?page=0&size=10` → paginated comments
- `POST /api/tasks/{taskId}/comments` → add comment

### 3.4 Services

**`ProjectService`**:
- `listByUser(userId)` — finds projects via membership table, sorts newest first
- `create(request, userId)` — saves Project + adds creator as OWNER ProjectMember in one transaction
- `update(id, request, userId)` — `requireOwner` check first
- `delete(id, userId)` — `requireOwner` check first
- `addMember / removeMember` — OWNER only, validates not already member
- `requireMembership(projectId, userId)` — throws `IllegalArgumentException` if not member (returns 400)
- `requireOwner(projectId, userId)` — throws if not OWNER

**`TaskService`**:
- `listByProject(projectId, status, priority, pageable, userId)` — membership check, then paginated query with nullable filters
- `getById(id, userId)` — loads task, checks membership via `task.getProject().getId()`
- `create(projectId, request, userId)` — membership check, creates task, optionally creates audit record
- `update(id, request, userId)` — membership check; handles unassign flag; handles assignee change (close old audit, open new one)
- `delete(id, userId)` — membership check, then delete
- `getAuditLog(taskId, userId)` — membership check, returns list of audit DTOs

**`CommentService`**:
- `listByTask(taskId, userId, pageable)` — membership check, paginated newest-first
- `create(taskId, request, userId)` — membership check, adds comment to task

### 3.5 Repositories

**`TaskRepository`**:
```java
Page<Task> findByProjectIdAndFilters(projectId, status, priority, pageable)
// JPQL: WHERE t.project.id = :projectId AND (:status IS NULL OR t.status = :status) AND (:priority IS NULL OR t.priority = :priority)
```

**`ProjectMemberRepository`**:
```java
boolean existsByProjectIdAndUserId(Long, Long)
boolean existsByProjectIdAndUserIdAndRole(Long, Long, MemberRole)
List<ProjectMember> findByUserId(Long)
List<ProjectMember> findByProjectId(Long)
void deleteByProjectIdAndUserId(Long, Long)
```

**`TaskAssignmentAuditRepository`**:
```java
List findByTaskIdOrderByAssignedAtDesc(Long)
@Query Optional<TaskAssignmentAudit> findOpenByTaskId(taskId)  // WHERE unassignedAt IS NULL
```

### 3.6 Security (task-service)

**`JwtUtil`** (validate only — no token issuing):
- `getUserIdFromToken(token)` → Long
- `validateToken(token)` → boolean

**`JwtAuthFilter`** — same as auth-service filter; sets `userId` as principal.

**`SecurityConfig`**:
- STATELESS, CSRF disabled
- Only `/actuator/health` is public
- CORS: `http://localhost:3000`

### 3.7 Exception Handling
`GlobalExceptionHandler`:
- `IllegalArgumentException` → 400 Bad Request `{"error": "...", "message": "..."}`
- `MethodArgumentNotValidException` → 400
- `Exception` → 500

### 3.8 application.yml (task-service)
```yaml
server.port: 8082
spring.datasource.url: jdbc:postgresql://localhost:5433/task_db
spring.datasource.username: task_user  (password: task_secret)
jwt.secret: task-management-jwt-secret-key-min-256-bits-for-hs256-algorithm
```

---

## 4. Frontend

### Tech stack
- React 18, Vite (port 3000)
- Redux Toolkit (`@reduxjs/toolkit` + `react-redux`)
- Ant Design 5 (UI components)
- Axios (HTTP client)
- React Router v6

### 4.1 File Structure
```
src/
├── api/
│   ├── axiosInstance.js   ← two Axios instances + interceptors
│   ├── tokenStore.js      ← in-memory + localStorage token registry
│   ├── authApi.js         ← login, register, refresh, getMe, getUsers
│   ├── projectsApi.js     ← project + member CRUD
│   └── tasksApi.js        ← task + comment + audit CRUD
├── store/
│   ├── index.js           ← configureStore (auth + projects + tasks)
│   ├── hooks.js           ← useAppDispatch, useAppSelector
│   └── slices/
│       ├── authSlice.js
│       ├── projectsSlice.js
│       └── tasksSlice.js
├── components/
│   └── Layout.jsx         ← sidebar + header shell (Outlet for pages)
├── pages/
│   ├── Login.jsx
│   ├── Register.jsx
│   ├── Dashboard.jsx      ← project list/create/edit/delete
│   ├── ProjectTasks.jsx   ← task table + member management (2 tabs)
│   └── TaskDetailPage.jsx ← full task ticket with comments + audit
├── App.jsx                ← Router + PrivateRoute / PublicRoute
└── main.jsx
```

### 4.2 Routing (App.jsx)
- `/login` → `<Login>` (PublicRoute — redirect to `/` if logged in)
- `/register` → `<Register>` (PublicRoute)
- `/` → `<Layout>` (PrivateRoute — redirect to `/login` if no token)
  - index → `<Dashboard>`
  - `projects/:projectId` → `<ProjectTasks>`
  - `projects/:projectId/tasks/:taskId` → `<TaskDetailPage>`
- `*` → redirect to `/`

### 4.3 Token Storage Strategy (3 layers)

| Layer | Where | Purpose |
|-------|-------|---------|
| `tokenStore.js` | In-memory variables + localStorage | Network layer reads this — synchronous, always current |
| Redux `state.auth` | React state | UI components check `accessToken` to know if logged in |
| `localStorage` | Browser storage | Survives page refresh |

**Order on login/refresh**: `setTokens()` first → `localStorage.setItem()` → then Redux state.

### 4.4 Axios Setup (axiosInstance.js)

Two instances:
1. **`publicAxios`** — no auth, no retry. Used for `/api/auth/*`.
2. **`api`** (default export) — authenticated. Has:
   - REQUEST interceptor → attaches `Authorization: Bearer <token>` from tokenStore
   - RESPONSE interceptor → unwraps `response.data`; on 401/403 → calls `attemptRefresh()` → retries; other errors → `extractError()`

**Race condition guard**: `refreshingPromise` singleton ensures only ONE refresh call fires even when N requests fail with 401 simultaneously.

### 4.5 Redux Slices

#### `authSlice`
State: `{ user, accessToken, refreshToken, expiresIn, users[], loading, error }`

Thunks:
- `login({ email, password })` → `POST /api/auth/login`
- `register({ name, email, password })` → `POST /api/auth/register`
- `refresh(refreshToken)` → `POST /api/auth/refresh`
- `fetchCurrentUser()` → `GET /api/users/me`
- `fetchUsers()` → `GET /api/users`
- `logout()` → client-side only (clears tokens)

Selectors: `selectToken`, `selectUser`, `selectUsers`, `selectAuthLoading`, `selectAuthError`

#### `projectsSlice`
State: `{ items[], members[], loading, error }`

Thunks: `fetchProjects`, `createProject`, `updateProject`, `deleteProject`, `fetchMembers`, `addMember`, `removeMember`

`addMember` thunk re-fetches member list after adding (returns fresh list as payload).
`deleteProject` thunk returns `id` so reducer can filter it out.

Reducer actions: `clearMembers` (called when leaving project page).

#### `tasksSlice`
State: `{ items[], pagination: {page, size, totalElements, totalPages}, loading, error }`

Thunks: `fetchTasks({ projectId, status, priority, page, size })`, `createTask`, `updateTask`, `deleteTask`

Spring Page response: `{ content, totalElements, totalPages, number, size }` → `items = content`.

Reducer actions: `clearTasks` (called on project page unmount).

### 4.6 Pages

#### `Login.jsx`
- Ant Design Form with email + password
- `dispatch(login({ email, password }))` → if fulfilled → `navigate('/')`

#### `Register.jsx`
- Ant Design Form with name + email + password
- `dispatch(register({ name, email, password }))` → if fulfilled → `navigate('/')`

#### `Dashboard.jsx`
- On mount: `dispatch(fetchProjects())`
- Shows project cards in a grid
- Create/Edit via Modal + Ant Design Form
- Delete via `Popconfirm` → `dispatch(deleteProject(id))`
- `isOwner(p) = p.createdById === currentUser?.id`
- Clicking a card → `navigate(\`/projects/${project.id}\`)`

#### `ProjectTasks.jsx`
Two tabs: Tasks | Members

Tasks tab:
- Server-side filters: status + priority (Select onChange → `dispatch(fetchTasks({...}))`)
- Ant Design Table with pagination (`pagination.page + 1` for 1-indexed Ant; `page - 1` when calling API)
- Create task → Modal form → `dispatch(createTask(...))`
- Delete task → `Popconfirm` → `dispatch(deleteTask(id))`
- Click task title → `navigate(\`/projects/${projectId}/tasks/${t.id}\`)`

Members tab:
- Cards with name + email + role tag
- OWNER only: Add member (Modal + Select) + Remove member (Popconfirm)

#### `TaskDetailPage.jsx` (local state, NOT Redux)
Data loaded via `useEffect` with direct API calls (`tasksApi.get`, `tasksApi.getAuditLog`, `projectsApi.listMembers`).
Comments loaded via `useCallback(loadComments, [taskId])`.

Sections:
- Title + status/priority badges
- Details grid: Status dropdown (inline edit), Assignee dropdown (inline edit), Reporter, Created date
- Comments tab: textarea + "Save" button, paginated list
- Assignment History tab: `Timeline` component

Inline updates call `tasksApi.update(taskId, { status: newStatus })` directly and update local `task` state.

### 4.7 vite.config.js (proxy)
```js
'/api/auth'     → http://localhost:8081
'/api/users'    → http://localhost:8081
'/api/projects' → http://localhost:8082
'/api/tasks'    → http://localhost:8082
```

---

## 5. Database Schema

### auth_db (PostgreSQL, port 5432)
```sql
users (id, name, email UNIQUE, password_hash, created_at)
refresh_tokens (id, user_id, token_hash UNIQUE, expires_at, created_at)
```

### task_db (PostgreSQL, port 5433)
```sql
projects (id, name, description, created_by_id, created_at)

project_members (id, project_id, user_id, role, joined_at)
  UNIQUE(project_id, user_id)

tasks (id, title, description, status, priority, project_id FK projects,
       created_by_id, assignee_id, created_at, updated_at)
  INDEX: project_id, status, priority, assignee_id

comments (id, content, task_id FK tasks, author_id, created_at)
  INDEX: task_id

task_assignment_audit (id, task_id, assignee_id, assigned_by_id, assigned_at, unassigned_at)
```

---

## 6. API Endpoints

### Auth Service (port 8081)

| Method | Path | Auth | Body | Returns |
|--------|------|------|------|---------|
| POST | /api/auth/register | ❌ | `{name, email, password}` | `AuthResponse` |
| POST | /api/auth/login | ❌ | `{email, password}` | `AuthResponse` |
| POST | /api/auth/refresh | ❌ | `{refreshToken}` | `AuthResponse` |
| GET | /api/users/me | ✅ | — | `UserDto` |
| GET | /api/users | ✅ | — | `UserDto[]` |
| GET | /api/users/{id} | ✅ | — | `UserDto` |

**AuthResponse shape:**
```json
{
  "accessToken": "eyJ...",
  "refreshToken": "eyJ...",
  "type": "Bearer",
  "expiresIn": 900,
  "user": { "id": 1, "name": "Alice", "email": "alice@x.com", "createdAt": "..." }
}
```

### Task Service (port 8082)

| Method | Path | Body / Params | Returns |
|--------|------|--------------|---------|
| GET | /api/projects | — | `ProjectDto[]` |
| POST | /api/projects | `{name, description}` | `ProjectDto` |
| PUT | /api/projects/{id} | `{name, description}` | `ProjectDto` |
| DELETE | /api/projects/{id} | — | 204 |
| GET | /api/projects/{id}/members | — | `ProjectMemberDto[]` |
| POST | /api/projects/{id}/members | `{userId}` | `ProjectMemberDto` |
| DELETE | /api/projects/{id}/members/{userId} | — | 204 |
| GET | /api/projects/{id}/tasks | `?page=0&size=20&status=&priority=` | `Page<TaskDto>` |
| POST | /api/projects/{id}/tasks | `{title, description, status, priority, assigneeId}` | `TaskDto` |
| GET | /api/tasks/{id} | — | `TaskDto` |
| PUT | /api/tasks/{id} | `{title?, description?, status?, priority?, assigneeId?, unassign?}` | `TaskDto` |
| DELETE | /api/tasks/{id} | — | 204 |
| GET | /api/tasks/{id}/audit | — | `TaskAssignmentAuditDto[]` |
| GET | /api/tasks/{id}/comments | `?page=0&size=10` | `Page<CommentDto>` |
| POST | /api/tasks/{id}/comments | `{content}` | `CommentDto` |

**Page<T> shape:**
```json
{
  "content": [...],
  "totalElements": 42,
  "totalPages": 3,
  "number": 0,
  "size": 20
}
```

---

## 7. Key Code Patterns

### 7.1 Getting userId from JWT in any Controller
```java
// In any controller method that has `Authentication auth` parameter:
Long userId = (Long) auth.getPrincipal();
```
This works because `JwtAuthFilter` sets `new UsernamePasswordAuthenticationToken(userId, null, [])`.

### 7.2 Membership check in Task Service
```java
projectService.requireMembership(projectId, userId);
// Throws IllegalArgumentException("Project not found or access denied") → 400
```

### 7.3 JPQL nullable filter pattern
```java
@Query("SELECT t FROM Task t WHERE t.project.id = :projectId " +
       "AND (:status IS NULL OR t.status = :status) " +
       "AND (:priority IS NULL OR t.priority = :priority)")
Page<Task> findByProjectIdAndFilters(...);
```

### 7.4 Pagination in controller
```java
Pageable pageable = PageRequest.of(page, Math.min(size, 100));
return ResponseEntity.ok(taskService.listByProject(projectId, status, priority, pageable, userId));
```

### 7.5 Audit record lifecycle
- **On task creation with assignee**: `createAuditRecord(taskId, assigneeId, userId)`
- **On task update with new assignee**: `closeOpenAudit(taskId)` + `createAuditRecord(taskId, newAssigneeId, userId)`
- **On unassign**: `closeOpenAudit(taskId)` + `task.setAssigneeId(null)`
- `closeOpenAudit` finds the record WHERE `unassignedAt IS NULL` and sets it to `Instant.now()`

### 7.6 Redux async thunk pattern
```js
// In component:
const res = await dispatch(createTask({ projectId, title, ... })).unwrap()
// .unwrap() throws if rejected, returns payload if fulfilled
```

### 7.7 Frontend pagination (0-indexed API, 1-indexed Ant Design)
```js
// Displaying: pagination.page + 1  (convert 0→1 for Ant Design)
// Calling API: page - 1            (convert 1→0 for Spring)
```

### 7.8 Token refresh flow
1. Request fails with 401/403
2. `attemptRefresh()` fires once (singleton `refreshingPromise`)
3. `store.dispatch(refresh(currentRefreshToken))` → `POST /api/auth/refresh`
4. If fulfilled → `setTokens(newAccess, newRefresh)` called synchronously
5. Retry original request with new token

---

## 8. How to Explain Each Feature

### 8.1 Authentication (Register / Login)
> "The Auth Service handles all authentication. When a user registers, we hash their password with BCrypt and store it. We then issue two JWTs: a short-lived access token (15 min) for API calls, and a long-lived refresh token (7 days) for obtaining new access tokens. The refresh token is stored in the database as a SHA-256 hash — we never store the raw token. On login, we first delete all existing refresh tokens for that user to enforce single-session security."

### 8.2 JWT Validation in Task Service
> "The Task Service shares the same JWT secret as the Auth Service. When a request arrives, the JwtAuthFilter validates the token's signature using this shared secret, extracts the userId from the `sub` claim, and puts it in Spring's SecurityContext. No HTTP call to Auth Service happens — this keeps latency low."

### 8.3 Refresh Token Rotation (Midpoint Strategy)
> "When a client calls /refresh, we first check if the token hash exists in our database. If not, it means the token was already used — this could indicate theft. In that case, we invalidate ALL sessions for that user. If it's valid, we apply a midpoint rule: if more than half the token's lifetime remains, we return the same token unchanged (this limits how long a stolen token can be extended). Past the midpoint, we issue a fresh token with a full 7-day lifetime."

### 8.4 GET API for Tasks (with pagination)
> "GET /api/projects/{projectId}/tasks returns a paginated list. We use Spring Data's `Pageable` — the caller passes `?page=0&size=20`. We also support optional filters `?status=TODO&priority=HIGH`. The JPQL query uses the `IS NULL OR` trick so the same query covers both filtered and unfiltered calls. The response is a Spring `Page` object with `content`, `totalElements`, `totalPages`, etc."

### 8.5 POST API for Tasks
> "POST /api/projects/{projectId}/tasks creates a new task. We first check that the caller is a project member (`requireMembership`). We set defaults for status (TODO) and priority (MEDIUM) if not provided. If an assigneeId is provided, we also create an audit record in `task_assignment_audit` to track who assigned whom and when."

### 8.6 PATCH/PUT API for Tasks
> "PUT /api/tasks/{id} supports partial updates — any field not provided is simply not updated. The `UpdateTaskRequest` has nullable fields. For assignment changes, we track history: if the assignee changes, we close the existing open audit record (stamp `unassignedAt`) and create a new one."

### 8.7 DELETE API for Tasks
> "DELETE /api/tasks/{id} checks membership, then deletes the task. Because `Task` has `cascade = CascadeType.ALL` on its comments relationship, all comments are deleted automatically."

### 8.8 Frontend API Integration
> "The frontend uses Axios with two instances. The authenticated instance has a request interceptor that attaches the Bearer token, and a response interceptor that handles 401s by calling /auth/refresh and retrying the failed request. A `refreshingPromise` singleton prevents multiple concurrent refresh calls. The response interceptor also unwraps `response.data` so every API function returns the JSON payload directly."

### 8.9 Redux State Management
> "We use Redux Toolkit with three slices: auth (tokens + user), projects (project list + members), tasks (task list + pagination). For async operations we use `createAsyncThunk` which automatically dispatches pending/fulfilled/rejected actions. Components use `useAppSelector` to subscribe to state and `dispatch` to trigger actions."

### 8.10 Debouncing for Search/Filter
> "Debouncing delays the API call until the user stops typing. We use `useEffect` with a `setTimeout` — when the input changes, we clear the previous timer and start a new 300ms countdown. Only when the countdown completes do we dispatch `fetchTasks`. This prevents one API call per keystroke."

Example:
```js
useEffect(() => {
  const timer = setTimeout(() => {
    dispatch(fetchTasks({ projectId, search: searchText }))
  }, 300)
  return () => clearTimeout(timer)
}, [searchText])
```

---

## Docker Compose
```yaml
postgres-auth: image postgres:15-alpine, port 5432, db=auth_db, user=auth_user, pass=auth_secret
postgres-task: image postgres:15-alpine, port 5433 (host)→5432 (container), db=task_db, user=task_user, pass=task_secret
```
Run: `docker compose up -d`

## Running
1. `docker compose up -d` — start both databases
2. `cd auth-service && ./gradlew bootRun` — port 8081
3. `cd task-service && ./gradlew bootRun` — port 8082
4. `cd frontend && npm run dev` — port 3000

## Build Dependencies (both services)
- Spring Boot 3.2.0
- spring-boot-starter-web, data-jpa, security, validation
- postgresql driver
- jjwt-api/impl/jackson 0.12.3
- Java 17, Gradle
