// Only answer requests from the embedding ChatGPT page for this specific frame.
window.addEventListener('message', (event) => {
  if (
    event.origin !== 'https://chatgpt.com' ||
    event.source !== parent ||
    event.data?.type !== 'CHATBASE_CAPTURE'
  )
    return;
  const source = document.documentElement.outerHTML;
  if (source.length < 2_000_000)
    parent.postMessage({ type: 'CHATBASE_FRAME', source }, event.origin);
});
