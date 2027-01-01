import axios from "axios";

const API_BASE_URL = import.meta.env.VITE_API_URL || "";

export const AUTH_TOKEN_KEY = "legallens_token";
export const AUTH_USER_KEY = "legallens_user";
export const ACTIVE_DOC_KEY = "legallens_active_doc";

export function clearClientSession() {
  localStorage.removeItem(AUTH_TOKEN_KEY);
  localStorage.removeItem(AUTH_USER_KEY);
  sessionStorage.removeItem(ACTIVE_DOC_KEY);
}

export const apiClient = axios.create({
  baseURL: API_BASE_URL,
  timeout: 120000,
  headers: {
    "Content-Type": "application/json",
  },
});

// Automatically attach Bearer JWT token to authenticated requests
apiClient.interceptors.request.use((config) => {
  const token = localStorage.getItem(AUTH_TOKEN_KEY);
  if (token) {
    config.headers = config.headers || {};
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

// Handle 401 session expiration cleanly
apiClient.interceptors.response.use(
  (response) => response,
  (error) => {
    const status = error?.response?.status;
    const url = error?.config?.url || "";
    if (status === 401 && !url.includes("/api/auth/login") && !url.includes("/api/auth/register")) {
      clearClientSession();
    }
    return Promise.reject(error);
  }
);

export async function registerAccount(payload: { name: string; email: string; password: string }) {
  const response = await apiClient.post("/api/auth/register", payload);
  return response.data;
}

export async function loginAccount(payload: { email: string; password: string }) {
  const response = await apiClient.post("/api/auth/login", payload);
  return response.data;
}

export async function fetchCurrentUser() {
  const response = await apiClient.get("/api/auth/me");
  return response.data;
}

export async function requestEmailVerificationApi() {
  const response = await apiClient.post("/api/auth/request-email-verification");
  return response.data;
}

export async function verifyEmailTokenApi(token: string) {
  const response = await apiClient.post("/api/auth/verify-email", { token });
  return response.data;
}

export async function logoutAccount() {
  try {
    await apiClient.post("/api/auth/logout");
  } catch {
    // Always clear client session even if token already expired
  } finally {
    clearClientSession();
  }
}

export async function analyzeDocument(
  file: File,
  recipientEmail?: string,
  onProgress?: (percent: number) => void,
  redactPii = true,
  allowUnredactedImageAI = false
) {
  const formData = new FormData();
  formData.append("file", file);
  formData.append("redactPii", String(redactPii));
  if (allowUnredactedImageAI) {
    formData.append("allowUnredactedImageAI", "true");
  }
  if (recipientEmail) {
    formData.append("recipientEmail", recipientEmail);
  }

  const response = await apiClient.post("/api/documents/analyze", formData, {
    headers: { "Content-Type": "multipart/form-data" },
    onUploadProgress: (progressEvent) => {
      if (progressEvent.total && onProgress) {
        const percent = Math.round((progressEvent.loaded * 100) / progressEvent.total);
        onProgress(percent);
      }
    },
  });
  return response.data;
}

export async function queryChat(sessionId: string, question: string) {
  const response = await apiClient.post("/api/chat/query", { sessionId, question });
  return response.data;
}

export async function getTasks(sessionId?: string) {
  const response = await apiClient.get("/api/tasks", { params: { sessionId } });
  return response.data;
}

export async function createTask(taskData: {
  sessionId?: string;
  title: string;
  deadline: string;
  clauseRef?: string;
  recipientEmail?: string;
}) {
  const response = await apiClient.post("/api/tasks", taskData);
  return response.data;
}

export async function toggleTask(taskId: string) {
  const response = await apiClient.patch(`/api/tasks/${taskId}/toggle`);
  return response.data;
}

export async function getDocumentSession(sessionId: string) {
  const response = await apiClient.get(`/api/documents/${sessionId}`);
  return response.data;
}

export async function listDocumentSessions() {
  const response = await apiClient.get("/api/documents");
  return response.data;
}

export async function verifyAuthenticity(file: File, sessionId?: string) {
  const formData = new FormData();
  formData.append("file", file);
  if (sessionId) formData.append("sessionId", sessionId);

  const response = await apiClient.post("/api/documents/verify-authenticity", formData, {
    headers: { "Content-Type": "multipart/form-data" },
  });
  return response.data;
}

export async function simulateScenario(
  sessionId: string,
  payload: { noticeDaysProvided: number; exitMode: "early" | "term" | "mutual"; explicitWaiver?: boolean },
  signal?: AbortSignal
) {
  const response = await apiClient.post(
    `/api/documents/${encodeURIComponent(sessionId)}/simulate`,
    payload,
    { signal }
  );
  return response.data;
}

export async function purgeSession(sessionId: string) {
  const response = await apiClient.delete(`/api/documents/${encodeURIComponent(sessionId)}`);
  return response.data;
}

export async function compareDocumentSessions(payload: {
  sessionIdA: string;
  sessionIdB: string;
  userParty?: "tenant" | "landlord" | "counterparty" | "neutral";
}) {
  const response = await apiClient.post("/api/documents/compare", payload);
  return response.data;
}

export async function evaluateDocumentCompliance(payload: {
  sessionId: string;
  documentType?: string;
  jurisdiction: string;
  region?: string;
}) {
  const response = await apiClient.post("/api/documents/compliance", payload);
  return response.data;
}

export async function requestNegotiationDraft(
  sessionId: string,
  payload: {
    clauseId: string;
    role: string;
    objectives?: string[];
    riskTolerance?: "low" | "moderate" | "high";
    nonNegotiables?: string[];
    strategy?: "conservative" | "balanced" | "user_favorable";
    customProposedText?: string;
    amendments?: Array<{ clauseId: string; proposedText: string }>;
  }
) {
  const response = await apiClient.post(
    `/api/documents/${encodeURIComponent(sessionId)}/negotiate`,
    payload
  );
  return response.data;
}

export async function requestNegotiationPlaybook(
  sessionId: string,
  payload: {
    profile: Record<string, any>;
    acceptedDrafts: any[];
  }
) {
  const response = await apiClient.post(
    `/api/documents/${encodeURIComponent(sessionId)}/negotiate/playbook`,
    payload
  );
  return response.data;
}

export async function listCollections() {
  const response = await apiClient.get("/api/collections");
  return response.data;
}

export async function createCollection(payload: {
  name: string;
  documents: Array<{ sessionId: string; role: string }>;
}) {
  const response = await apiClient.post("/api/collections", payload);
  return response.data;
}

export async function fetchCollectionGraph(collectionId: string) {
  const response = await apiClient.get(`/api/collections/${encodeURIComponent(collectionId)}/graph`);
  return response.data;
}

export async function propagateCollectionAmendment(
  collectionId: string,
  payload: { sessionId: string; clauseId: string; proposedText: string }
) {
  const response = await apiClient.post(
    `/api/collections/${encodeURIComponent(collectionId)}/propagate`,
    payload
  );
  return response.data;
}

export async function queryCollection(collectionId: string, question: string) {
  const response = await apiClient.post(`/api/collections/${encodeURIComponent(collectionId)}/query`, {
    question,
  });
  return response.data;
}

export async function deleteCollectionApi(collectionId: string) {
  const response = await apiClient.delete(`/api/collections/${encodeURIComponent(collectionId)}`);
  return response.data;
}

export async function translateDocumentClause(
  sessionId: string,
  payload: { clauseId: string; targetLang: "en" | "hi" | "mr"; mode: "simple" | "professional" }
) {
  const response = await apiClient.post(
    `/api/documents/${encodeURIComponent(sessionId)}/translate`,
    payload
  );
  return response.data;
}

export async function listReviewWorkspaces() {
  const response = await apiClient.get("/api/reviews");
  return response.data;
}

export async function createReviewWorkspace(payload: { name: string; sessionId: string }) {
  const response = await apiClient.post("/api/reviews", payload);
  return response.data;
}

export async function fetchReviewWorkspace(workspaceId: string) {
  const response = await apiClient.get(`/api/reviews/${encodeURIComponent(workspaceId)}`);
  return response.data;
}

export async function deleteReviewWorkspace(workspaceId: string) {
  const response = await apiClient.delete(`/api/reviews/${encodeURIComponent(workspaceId)}`);
  return response.data;
}

export async function inviteToWorkspace(workspaceId: string, payload: { recipientEmail: string; role: string }) {
  const response = await apiClient.post(`/api/reviews/${encodeURIComponent(workspaceId)}/invite`, payload);
  return response.data;
}

export async function acceptWorkspaceInvitation(token: string) {
  const response = await apiClient.post("/api/reviews/invitations/accept", { token });
  return response.data;
}

export async function revokeWorkspaceMember(workspaceId: string, userId: string) {
  const response = await apiClient.delete(`/api/reviews/${encodeURIComponent(workspaceId)}/members/${encodeURIComponent(userId)}`);
  return response.data;
}

export async function postWorkspaceComment(workspaceId: string, payload: { clauseId: string; text: string }) {
  const response = await apiClient.post(`/api/reviews/${encodeURIComponent(workspaceId)}/comments`, payload);
  return response.data;
}

export async function postWorkspaceProposal(workspaceId: string, payload: { clauseId: string; proposedText: string; rationale?: string }) {
  const response = await apiClient.post(`/api/reviews/${encodeURIComponent(workspaceId)}/proposals`, payload);
  return response.data;
}

export async function transitionWorkspaceProposal(workspaceId: string, proposalId: string, nextState: string) {
  const response = await apiClient.patch(
    `/api/reviews/${encodeURIComponent(workspaceId)}/proposals/${encodeURIComponent(proposalId)}/transition`,
    { nextState }
  );
  return response.data;
}

export async function fetchReviewReport(workspaceId: string) {
  const response = await apiClient.get(`/api/reviews/${encodeURIComponent(workspaceId)}/report`);
  return response.data;
}

export async function checkHealth() {
  const response = await apiClient.get("/api/health");
  return response.data;
}

export default {
  registerAccount,
  loginAccount,
  fetchCurrentUser,
  requestEmailVerificationApi,
  verifyEmailTokenApi,
  logoutAccount,
  clearClientSession,
  analyzeDocument,
  verifyAuthenticity,
  queryChat,
  getTasks,
  createTask,
  toggleTask,
  getDocumentSession,
  listDocumentSessions,
  simulateScenario,
  purgeSession,
  compareDocumentSessions,
  evaluateDocumentCompliance,
  requestNegotiationDraft,
  requestNegotiationPlaybook,
  listCollections,
  createCollection,
  fetchCollectionGraph,
  propagateCollectionAmendment,
  queryCollection,
  deleteCollectionApi,
  translateDocumentClause,
  listReviewWorkspaces,
  createReviewWorkspace,
  fetchReviewWorkspace,
  deleteReviewWorkspace,
  inviteToWorkspace,
  acceptWorkspaceInvitation,
  revokeWorkspaceMember,
  postWorkspaceComment,
  postWorkspaceProposal,
  transitionWorkspaceProposal,
  fetchReviewReport,
  checkHealth,
};
