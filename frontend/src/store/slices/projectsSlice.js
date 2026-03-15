/**
 * projectsSlice.js — Redux slice for projects and project members.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * STATE OWNED BY THIS SLICE
 * ─────────────────────────────────────────────────────────────────────────────
 *   state.projects = {
 *     items:   Project[]      — list of all projects the user can see
 *     members: ProjectMember[] — members of the currently-viewed project
 *     loading: boolean        — true while any API call is in-flight
 *     error:   string | null  — last error message
 *   }
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * HOW OPTIMISTIC / PESSIMISTIC UPDATES WORK HERE
 * ─────────────────────────────────────────────────────────────────────────────
 * We use PESSIMISTIC updates: we only change the Redux state AFTER the API
 * call succeeds (in the .fulfilled handler). This is simpler and always correct.
 *
 * The alternative (optimistic) updates the UI immediately and rolls back on
 * error — useful for snappy UX on slow connections, but more complex to code.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * IMMER — why you can "mutate" state in reducers
 * ─────────────────────────────────────────────────────────────────────────────
 * Redux requires immutable state updates. Normally you'd write:
 *   return { ...state, items: [...state.items, action.payload] }
 *
 * RTK wraps every reducer with Immer, which lets you write:
 *   state.items.unshift(action.payload)          ← looks like mutation
 * Immer intercepts these writes and produces a new immutable object for you.
 */

import { createSlice, createAsyncThunk } from '@reduxjs/toolkit'
import { projectsApi } from '../../api/projectsApi'

// ── Initial State ─────────────────────────────────────────────────────────────
const initialState = {
  items:   [],     // Project objects for the current page
  pagination: {    // mirrors Spring's Page response fields
    page:          0,
    size:          6,
    totalElements: 0,
    totalPages:    0,
  },
  members: [],     // ProjectMember objects for the currently-viewed project
  loading: false,
  error:   null,
}

// ── Async Thunks ──────────────────────────────────────────────────────────────
// Each thunk = one API operation.
// dispatch(fetchProjects()) → pending → API call → fulfilled/rejected

/** GET /api/projects?page=&size= — load one page of the user's project list */
export const fetchProjects = createAsyncThunk(
  'projects/fetch',
  async ({ page = 0, size = 6 } = {}) => projectsApi.list(page, size)
)

/** POST /api/projects — create a new project */
export const createProject = createAsyncThunk(
  'projects/create',
  async (params) => projectsApi.create(params.name, params.description)
)

/** PUT /api/projects/:id — update an existing project */
export const updateProject = createAsyncThunk(
  'projects/update',
  async (params) => projectsApi.update(params.id, params.name, params.description)
)

/**
 * DELETE /api/projects/:id — delete a project.
 *
 * The API returns 204 No Content (no body), so the thunk returns the id
 * manually so the reducer knows which item to remove from the list.
 */
export const deleteProject = createAsyncThunk(
  'projects/delete',
  async (id) => {
    await projectsApi.delete(id)
    return id   // pass id as payload so the reducer can filter it out
  }
)

/** GET /api/projects/:id/members — load members for one project */
export const fetchMembers = createAsyncThunk(
  'projects/fetchMembers',
  async (projectId) => projectsApi.listMembers(projectId)
)

/**
 * POST /api/projects/:id/members — add a user, then re-fetch the member list.
 * Re-fetching ensures we always have the latest server state (including role).
 */
export const addMember = createAsyncThunk(
  'projects/addMember',
  async (params) => {
    await projectsApi.addMember(params.projectId, params.userId)
    return projectsApi.listMembers(params.projectId)  // return fresh list as payload
  }
)

/**
 * DELETE /api/projects/:id/members/:userId — remove a member.
 * Returns userId as payload so the reducer knows which entry to drop.
 */
export const removeMember = createAsyncThunk(
  'projects/removeMember',
  async (params) => {
    await projectsApi.removeMember(params.projectId, params.userId)
    return params.userId
  }
)

// ── Slice ─────────────────────────────────────────────────────────────────────

const projectsSlice = createSlice({
  name: 'projects',
  initialState,

  // ── Synchronous reducers ──────────────────────────────────────────────────
  reducers: {
    /**
     * clearMembers — called when navigating away from a project page.
     * Prevents stale member data from showing for a split second on the next project.
     */
    clearMembers: (state) => {
      state.members = []
    },
  },

  // ── Async reducers ────────────────────────────────────────────────────────
  extraReducers: (builder) => {
    builder

      // ── fetchProjects ───────────────────────────────────────────────────────
      // action.payload is a Spring Page object:
      // { content, number, size, totalElements, totalPages, ... }
      .addCase(fetchProjects.pending,   (state)         => { state.loading = true;  state.error = null })
      .addCase(fetchProjects.rejected,  (state, action) => { state.loading = false; state.error = action.error.message || 'Failed to load projects' })
      .addCase(fetchProjects.fulfilled, (state, action) => {
        state.loading          = false
        state.items            = action.payload.content
        state.pagination.page          = action.payload.number
        state.pagination.size          = action.payload.size
        state.pagination.totalElements = action.payload.totalElements
        state.pagination.totalPages    = action.payload.totalPages
      })

      // ── createProject ───────────────────────────────────────────────────────
      // Increment totalElements so the pagination count stays accurate.
      // The items list will be refreshed on the next fetchProjects call.
      .addCase(createProject.fulfilled, (state, action) => {
        state.items.unshift(action.payload)
        state.pagination.totalElements += 1
      })

      // ── updateProject ───────────────────────────────────────────────────────
      // Find the old entry by id and replace it in-place with the updated object.
      .addCase(updateProject.fulfilled, (state, action) => {
        const index = state.items.findIndex((p) => p.id === action.payload.id)
        if (index >= 0) state.items[index] = action.payload
      })

      // ── deleteProject ───────────────────────────────────────────────────────
      // action.payload = the id we returned from the thunk
      .addCase(deleteProject.fulfilled, (state, action) => {
        state.items = state.items.filter((p) => p.id !== action.payload)
        state.pagination.totalElements = Math.max(0, state.pagination.totalElements - 1)
      })

      // ── fetchMembers / addMember ────────────────────────────────────────────
      // Both replace the members array with a fresh list from the server.
      .addCase(fetchMembers.fulfilled, (state, action) => {
        state.members = action.payload
      })
      .addCase(addMember.fulfilled, (state, action) => {
        state.members = action.payload   // fresh list returned from addMember thunk
      })

      // ── removeMember ────────────────────────────────────────────────────────
      // action.payload = userId we returned from the thunk
      .addCase(removeMember.fulfilled, (state, action) => {
        state.members = state.members.filter((m) => m.userId !== action.payload)
      })
  },
})

// ── Exports ───────────────────────────────────────────────────────────────────
export const { clearMembers } = projectsSlice.actions

// Selectors
export const selectProjectLoading = (state) => state.projects.loading
export const selectProjectError   = (state) => state.projects.error

export default projectsSlice.reducer
