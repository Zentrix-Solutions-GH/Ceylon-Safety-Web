'use server';
// Client components cannot import the re-exporting index.ts: Next.js only allows async
// functions declared in a "use server" file. Each wrapped action checks permission itself.
import {
  changeDocumentPrice as _changeDocumentPrice,
  startDocumentFileUpload as _startDocumentFileUpload,
  completeDocumentFileUpload as _completeDocumentFileUpload,
  setDocumentStatus as _setDocumentStatus,
  countArticleRefs as _countArticleRefs,
} from './documents';

export async function changeDocumentPrice(...args: Parameters<typeof _changeDocumentPrice>) {
  return _changeDocumentPrice(...args);
}

export async function startDocumentFileUpload(...args: Parameters<typeof _startDocumentFileUpload>) {
  return _startDocumentFileUpload(...args);
}

export async function completeDocumentFileUpload(...args: Parameters<typeof _completeDocumentFileUpload>) {
  return _completeDocumentFileUpload(...args);
}

export async function setDocumentStatus(...args: Parameters<typeof _setDocumentStatus>) {
  return _setDocumentStatus(...args);
}

export async function countArticleRefs(...args: Parameters<typeof _countArticleRefs>) {
  return _countArticleRefs(...args);
}
