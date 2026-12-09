// Use the browser's PDF viewer for zoom and print, with a separate original-file download.
export function setPdfLinks(view, download, source, {page,filename}={}) {
  view.hidden=download.hidden=!source;
  if (!source) return;
  view.href=page ? source+'#page='+page : source;
  view.target='_blank';
  view.rel='noopener';
  download.href=source;
  download.download=filename ?? '';
}
