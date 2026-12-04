import { carouselSlides } from './carousel.mjs';
import { copyScore, resultShare } from './race-result.mjs';
import { mediaRequest, postFor, xComposer } from './share-destinations.mjs';
import { roundVerdict } from './round-state.mjs';

const platforms = {
  instagram: { name: 'Instagram', url: 'https://www.instagram.com/', first: 'png' },
  tiktok: { name: 'TikTok', url: 'https://www.tiktok.com/upload', first: 'mp4' },
};
const formats = {
  mp4: { mime: 'video/mp4', extension: 'mp4', label: 'clip' },
  png: { mime: 'image/png', extension: 'png', label: 'card' },
  carousel: { mime: 'application/zip', extension: 'zip', label: 'slides (.zip)' },
};

export function createSharePanel({ apiBase, text, fitAllLettering }) {
  const $ = id => document.getElementById(id);
  const dialog = $('share-dialog');
  const video = $('media-video');
  const image = $('media-image');
  const formatButtons = [...$('media-formats').querySelectorAll('button')];
  let round, draft, platform, format, activeFiles, controller;
  const files = new Map();
  const captions = new Map();

  function resetMedia() {
    controller?.abort();
    controller = null;
    activeFiles = null;
    $('media-slides').replaceChildren();
    $('media-slides').hidden = true;
    if (video.hasAttribute('src')) { video.pause(); video.removeAttribute('src'); video.load(); }
    image.removeAttribute('src');
    for (const id of ['media-video', 'media-image', 'media-preview', 'media-save', 'media-send', 'media-retry']) $(id).hidden = true;
    $('media-save').removeAttribute('href');
  }

  function feedback(message) {
    text($('share-feedback'), message);
    $('share-manual').hidden = true;
  }

  async function copy(value, message) {
    const current = draft;
    if (!current) return;
    const outcome = await copyScore({ copyText: value });
    if (!dialog.open || current !== draft) return;
    feedback(outcome === 'copied' ? message : 'Select and copy the text below.');
    if (outcome === 'manual') {
      const field = $('share-manual');
      field.hidden = false;
      field.value = value;
      field.focus();
      field.select();
    }
  }

  async function prepare(selectedFormat) {
    resetMedia();
    format = selectedFormat;
    feedback('');
    const { name } = platforms[platform];
    const spec = formats[format];
    const post = postFor(draft, round, platform, format);
    $('media-caption').value = captions.get(platform + '.' + format) ?? post.copyText;
    for (const button of formatButtons) button.setAttribute('aria-pressed', String(button.dataset.format === format));
    text($('media-status'), 'Preparing your ' + spec.label + '…');
    const request = new AbortController();
    controller = request;
    try {
      let file = files.get(format);
      if (!file) {
        const response = await fetch(new URL('api/share-media', apiBase), {
          method: 'POST', credentials: 'same-origin', signal: request.signal,
          headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(mediaRequest(round, draft, format)),
        });
        if (!response.ok || response.headers.get('Content-Type')?.split(';')[0] !== spec.mime) throw new Error();
        const blob = await response.blob();
        if (request.signal.aborted) return;
        if (!blob.size) throw new Error();
        const filename = 'word-drift-' + round.seed.toLowerCase() + '-to-' + round.target.toLowerCase() + '.' + spec.extension;
        const slides = format === 'carousel' ? await carouselSlides(blob) : [];
        if (request.signal.aborted) return;
        file = { file: new File([blob], filename, { type: spec.mime }), url: URL.createObjectURL(blob),
          slides: slides.map(item => ({ file: item, url: URL.createObjectURL(item) })) };
        files.set(format, file);
      }
      if (request.signal.aborted) return;
      activeFiles = format === 'carousel' ? file.slides.map(slide => slide.file) : [file.file];
      $('media-save').href = file.url;
      $('media-save').download = file.file.name;
      text($('media-save'), 'Save ' + spec.label);
      $('media-save').hidden = false;
      $('media-send').hidden = !(navigator.share && navigator.canShare?.({ files: activeFiles }));
      if (format === 'carousel') {
        const links = file.slides.map((slide, index) => {
          const link = document.createElement('a');
          link.href = slide.url;
          link.download = slide.file.name;
          const thumb = document.createElement('img');
          thumb.src = slide.url;
          thumb.alt = '';
          link.append(thumb, 'Save ' + (index + 1));
          link.setAttribute('aria-label', 'Save slide ' + (index + 1) + ' of ' + file.slides.length);
          return link;
        });
        $('media-slides').replaceChildren(...links);
        $('media-slides').hidden = false;
      }
      if (format !== 'carousel') {
        const preview = format === 'mp4' ? video : image;
        preview.src = file.url;
        preview.hidden = false;
        $('media-preview').hidden = false;
      }
      const help = format === 'carousel' ? 'Save the slides and upload them in numbered order.'
        : platform === 'instagram' && format === 'png' ? 'Add the card to your Story. Use a link sticker for the draw.'
        : 'Upload the ' + spec.label + ' to ' + name + ' and paste your caption.';
      text($('media-status'), help);
    } catch {
      if (request.signal.aborted) return;
      text($('media-status'), 'The export isn’t ready. Retry or copy the caption and draw link.');
      $('media-retry').hidden = false;
    }
  }

  function edit(channel) {
    platform = channel;
    const { name, url, first } = platforms[channel];
    $('share-overview').hidden = true;
    $('share-editor').hidden = false;
    $('share-copy').hidden = true;
    text($('share-platform'), name);
    text($('media-open'), 'Open ' + name + ' ↗');
    $('media-open').href = url;
    text(formatButtons[0], round.shareMoment ? 'Choice replay' : 'Result clip');
    $('share-back').focus();
    dialog.scrollTop = 0;
    void prepare(first);
  }

  function overview() {
    resetMedia();
    $('share-editor').hidden = true;
    $('share-overview').hidden = false;
    $('share-copy').hidden = false;
    feedback('');
    fitAllLettering();
  }

  function open(result) {
    if (dialog.open) return;
    const canonical = document.querySelector('link[rel="canonical"]')?.getAttribute('href');
    const href = canonical && /^https?:\/\//i.test(canonical) ? canonical : location.href;
    draft = resultShare(result, href);
    if (!draft) return;
    round = result;
    text($('share-seed'), round.seed);
    text($('share-target'), round.target);
    text($('share-rule'), round.goalAtBuzzer ? 'AT ZERO' : 'GET TO');
    text($('share-verdict'), draft.won ? round.goalAtBuzzer ? 'ON TARGET AT ZERO' : 'DESTINATION REACHED' : 'CAUGHT AT THE BUZZER');
    text($('share-final'), round.current);
    text($('share-quip'), roundVerdict(round).title);
    $('score-ticket').classList.toggle('is-miss', !draft.won);
    text($('share-count'), draft.moves);
    text($('share-time'), draft.seconds);
    text($('share-skips'), draft.skipsUsed + '/5');
    const url = new URL(draft.url);
    $('share-play').href = url.href;
    text($('share-play-label'), url.searchParams.has('draw') ? 'PLAY THIS DRAW' : 'PLAY WORD DRIFT');
    $('share-play').setAttribute('aria-label', 'Play ' + round.seed + ' to ' + round.target + ' (opens in a new tab)');
    $('share-link-note').hidden = !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
    text($('share-link-note'), 'This playtest’s draw link opens on this device.');
    $('share-x').href = xComposer(postFor(draft, round, 'x', 'card'));
    overview();
    dialog.showModal();
    fitAllLettering();
  }

  for (const channel of Object.keys(platforms)) $('share-' + channel).addEventListener('click', () => edit(channel));
  for (const button of formatButtons) button.addEventListener('click', () => { if (button.dataset.format !== format) void prepare(button.dataset.format); });
  $('media-caption').addEventListener('input', () => captions.set(platform + '.' + format, $('media-caption').value));
  $('media-retry').addEventListener('click', () => void prepare(format));
  $('media-send').addEventListener('click', async () => {
    if (!activeFiles) return;
    const selected = activeFiles;
    try { await navigator.share({ files: selected }); }
    catch (error) { if (activeFiles === selected && error.name !== 'AbortError') feedback('Use Save to download the file for your post.'); }
  });
  $('copy-caption').addEventListener('click', () => void copy($('media-caption').value, 'Caption copied.'));
  $('copy-replay-link').addEventListener('click', () => void copy(postFor(draft, round, platform, format).url, 'Draw link copied.'));
  $('share-copy').addEventListener('click', () => void copy(postFor(draft, round, 'copy', 'card').copyText, 'Score and link copied.'));
  $('share-back').addEventListener('click', () => { overview(); $('share-' + platform).focus(); dialog.scrollTop = 0; });
  $('share-close').addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => {
    resetMedia();
    for (const file of files.values()) {
      URL.revokeObjectURL(file.url);
      for (const slide of file.slides) URL.revokeObjectURL(slide.url);
    }
    files.clear(); captions.clear();
    draft = null; round = null;
    $('share-result').focus();
  });
  dialog.addEventListener('click', event => {
    if (event.target !== dialog) return;
    const box = dialog.getBoundingClientRect();
    if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) dialog.close();
  });
  return { open };
}
