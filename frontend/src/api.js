/**
 * API client for the LLM Council backend.
 */

const API_BASE = 'http://127.0.0.1:8001';

async function requestError(response, fallback) {
  const payload = await response.json().catch(() => null);
  const detail = payload?.detail;
  if (typeof detail === 'string') return new Error(detail);
  if (Array.isArray(detail) && detail[0]?.msg) return new Error(detail[0].msg);
  return new Error(fallback);
}

export function parseSseBuffer(buffer, chunk) {
  const blocks = `${buffer}${chunk}`.split(/\r?\n\r?\n/);
  const remainder = blocks.pop() || '';
  const events = [];
  blocks.forEach((block) => {
    const payload = block
      .split(/\r?\n/)
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).trimStart())
      .join('\n');
    if (payload) events.push(JSON.parse(payload));
  });
  return { remainder, events };
}

export const api = {
  /**
   * List all conversations.
   */
  async listConversations() {
    const response = await fetch(`${API_BASE}/api/conversations`);
    if (!response.ok) {
      throw new Error('Failed to list conversations');
    }
    return response.json();
  },

  async searchConversations(query) {
    const response = await fetch(`${API_BASE}/api/conversations/search?q=${encodeURIComponent(query)}`);
    if (!response.ok) throw await requestError(response, 'Could not search conversations');
    return response.json();
  },

  async listModels() {
    const response = await fetch(`${API_BASE}/api/models`);
    if (!response.ok) throw new Error('Failed to load models');
    return response.json();
  },

  async updateApiKeys(keys) {
    const response = await fetch(`${API_BASE}/api/keys`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(keys),
    });
    if (!response.ok) throw await requestError(response, 'Could not save API keys');
    return response.json();
  },

  /**
   * Create a new conversation.
   */
  async createConversation(settings) {
    const response = await fetch(`${API_BASE}/api/conversations`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ settings }),
    });
    if (!response.ok) {
      throw new Error('Failed to create conversation');
    }
    return response.json();
  },

  async renameConversation(conversationId, title) {
    const response = await fetch(`${API_BASE}/api/conversations/${conversationId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title }),
    });
    if (!response.ok) throw new Error('Failed to rename conversation');
    return response.json();
  },

  async deleteConversation(conversationId) {
    const response = await fetch(`${API_BASE}/api/conversations/${conversationId}`, {
      method: 'DELETE',
    });
    if (!response.ok) throw new Error('Failed to delete conversation');
  },

  async deleteEmptyConversation(conversationId) {
    const response = await fetch(`${API_BASE}/api/conversations/${conversationId}/empty`, {
      method: 'DELETE',
    });
    return response.ok;
  },

  async updateDraft(conversationId, draft) {
    const response = await fetch(`${API_BASE}/api/conversations/${conversationId}/draft`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ draft }),
    });
    if (!response.ok) throw new Error('Failed to save draft');
    return response.json();
  },

  async markConversationViewed(conversationId) {
    const response = await fetch(`${API_BASE}/api/conversations/${conversationId}/viewed`, {
      method: 'POST',
    });
    if (!response.ok) throw new Error('Failed to mark conversation as viewed');
    return response.json();
  },

  async excludeModel(conversationId, runId, stage, model) {
    const response = await fetch(`${API_BASE}/api/conversations/${conversationId}/exclude-model`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ run_id: runId, stage, model }),
    });
    if (!response.ok) throw await requestError(response, 'Could not exclude model');
    return response.json();
  },

  async stopRun(conversationId, runId) {
    const response = await fetch(`${API_BASE}/api/conversations/${conversationId}/stop`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ run_id: runId }),
    });
    if (!response.ok) throw await requestError(response, 'Could not stop council');
    return response.json();
  },

  async setChairmanContinuation(conversationId, enabled) {
    const response = await fetch(`${API_BASE}/api/conversations/${conversationId}/chairman-continuation`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled }),
    });
    if (!response.ok) throw await requestError(response, 'Could not update chairman continuation');
    return response.json();
  },

  async sendChairmanMessage(conversationId, content) {
    const response = await fetch(`${API_BASE}/api/conversations/${conversationId}/chairman-message`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content }),
    });
    if (!response.ok) throw await requestError(response, 'Could not message chairman');
    return response.json();
  },

  /**
   * Get a specific conversation.
   */
  async getConversation(conversationId) {
    const response = await fetch(
      `${API_BASE}/api/conversations/${conversationId}`
    );
    if (!response.ok) {
      throw new Error('Failed to get conversation');
    }
    return response.json();
  },

  /**
   * Send a message in a conversation.
   */
  async sendMessage(conversationId, content, settings, attachments = []) {
    const response = await fetch(
      `${API_BASE}/api/conversations/${conversationId}/message`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ content, settings, attachments }),
      }
    );
    if (!response.ok) {
      throw new Error('Failed to send message');
    }
    return response.json();
  },

  /** Start a persisted background council run. */
  async startMessage(conversationId, content, settings, attachments = []) {
    const response = await fetch(
      `${API_BASE}/api/conversations/${conversationId}/message`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ content, settings, attachments }),
      }
    );

    if (!response.ok) throw await requestError(response, 'Failed to start council run');
    return response.json();
  },
};
