/**
 * projectsApi.js — project and member management endpoints.
 *
 * Uses the authenticated `api` Axios instance from axiosInstance.js.
 * The request interceptor automatically adds the Authorization header.
 * The response interceptor unwraps response.data, so every function here
 * returns the JSON payload directly (no need to call .data yourself).
 *
 * Axios serialises plain JS objects as JSON automatically when
 * Content-Type is application/json (set in axiosInstance DEFAULTS).
 * There is no need to manually call JSON.stringify().
 */
import api from './axiosInstance'

export const projectsApi = {
  /** GET /api/projects?page=0&size=6  → Page<Project> */
  async list(page = 0, size = 6) {
    return api.get('/api/projects', { params: { page, size } })
  },

  /** POST /api/projects  → Project */
  async create(name, description) {
    return api.post('/api/projects', { name, description: description || null })
  },

  /** PUT /api/projects/:id  → Project */
  async update(id, name, description) {
    return api.put(`/api/projects/${id}`, { name, description: description || null })
  },

  /** DELETE /api/projects/:id */
  async delete(id) {
    return api.delete(`/api/projects/${id}`)
  },

  /** GET /api/projects/:projectId/members  → ProjectMember[] */
  async listMembers(projectId) {
    return api.get(`/api/projects/${projectId}/members`)
  },

  /** POST /api/projects/:projectId/members  → ProjectMember */
  async addMember(projectId, userId) {
    return api.post(`/api/projects/${projectId}/members`, { userId })
  },

  /** DELETE /api/projects/:projectId/members/:userId */
  async removeMember(projectId, userId) {
    return api.delete(`/api/projects/${projectId}/members/${userId}`)
  },
}
