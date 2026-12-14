import 'dotenv/config';
import express from 'express';
import type { Request, Response } from 'express';
import { createServer } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Modality, type LiveServerMessage } from '@google/genai';
import { WebSocketServer, WebSocket } from 'ws';
import {
  ALLOWED_LIVE_VOICES,
  GEMINI_MODEL_MAP,
  checkGeminiCatalogAvailability,
  getGeminiLiveClient,
  invokeGeminiImage,
  invokeGeminiLlm,
  invokeGeminiTranscribe,
  invokeGeminiVision,
  isGeminiApiKeyConfigured,
  isPaidImageEnabled,
  type AllowedLiveVoice,
  type GeminiHistoryTurn,
  type GeminiRouteProfile,
} from './src/server/geminiService.ts';
import {
  invokeGroqChat,
  invokeOpenRouterChat,
  invokeParallelAuditCore,
  invokeUnifiedMasterLlm,
  supabaseCheckAuthSession,
  supabaseDeleteMemory,
  supabaseGetAuthCapabilities,
  supabaseInspectTableColumns,
  supabaseListBuckets,
  supabaseListRecords,
  supabaseSaveMemoryDeduplicated,
  supabaseSaveRecord,
  supabaseSearchMemories,
  supabaseSignInAnonymously,
  supabaseSignInWithPassword,
  supabaseSignUp,
  type ParallelAuditProviderId,
} from './src/server/externalProviders.ts';
import {
  exportSafeProjectBundle,
  inspectSafeProjectFile,
  listSafeProjectFiles,
} from './src/server/codeIntelligence.ts';
import {
  detectPromptInjection,
  executeControlledAction,
  executeRealWebResearch,
  type ResearchSourceKind,
} from './src/server/masterCapabilities.ts';

const __filename = fileURLToPath(import.meta.url);

// ---------------------------------------------------------------------------
// AUTORIDADE DO DONO (REINO MASTER)
// A senha do painel nao fica mais escrita no codigo: ela vem da variavel de
// ambiente REINO_OWNER_KEY, definida por voce no painel da hospedagem.
// ---------------------------------------------------------------------------
function ownerKeys(): string[] {
  return (process.env.REINO_OWNER_KEY ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item.length >= 12);
}

type OwnerCheck = { ok: true } | { ok: false; code: string; message: string };

function checkOwnerKey(provided: unknown): OwnerCheck {
  const allowed = ownerKeys();
  if (allowed.length === 0) {
    return {
      ok: false,
      code: 'OWNER_NOT_CONFIGURED',
      message:
        'Painel bloqueado: defina REINO_OWNER_KEY nas variaveis do servidor com 12 caracteres ou mais.',
    };
  }
  const value = typeof provided === 'string' ? provided.trim() : '';
  if (!value || !allowed.includes(value)) {
    return {
      ok: false,
      code: 'OWNER_ONLY',
      message: 'Chave de administrador invalida. Area restrita ao dono do REINO IA.',
    };
  }
  return { ok: true };
}

/** Le a chave do cabecalho X-Reino-Authority ou do campo authority no corpo. */
function chaveDoDono(req: Request): unknown {
  const header = req.headers['x-reino-authority'];
  if (typeof header === 'string' && header.trim()) return header;
  const body = req.body as Record<string, unknown> | undefined;
  return body?.authority;
}

const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';

// PARTE 1 DE 8 - as partes seguintes sao escritas na sequencia.
