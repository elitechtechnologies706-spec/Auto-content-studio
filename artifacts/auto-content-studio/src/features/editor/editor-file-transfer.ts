let pendingEditorFile: File | null = null;

export function sendFileToEditor(file: File) {
  pendingEditorFile = file;
}

export function takeEditorFile() {
  const file = pendingEditorFile;
  pendingEditorFile = null;
  return file;
}
