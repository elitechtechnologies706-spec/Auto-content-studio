import { useState, type FormEvent, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowRight, Check, Clipboard, ExternalLink, RefreshCw, Sparkles } from 'lucide-react';
import { Link, useLocation, useParams } from 'wouter';
import {
  getListIdeasQueryKey,
  getListFlowPromptsQueryKey,
  useCreateRepurposedDraft,
  useGenerateFlowPrompts,
  useGenerateIdeas,
  useListFlowPrompts,
  useListIdeas,
  useRepurposePost,
  useUseIdea,
} from '@workspace/api-client-react';
import type { ContentIdea, FlowPrompt, RepurposeVariant } from '@workspace/api-client-react';
import './content-tools.css';

const cookieRequest = { credentials: 'include' as RequestCredentials };

function ToolFrame({ eyebrow, title, description, children }: { eyebrow: string; title: string; description: string; children: ReactNode }) {
  return <section className="ct-workspace">
    <header className="ct-heading">
      <div><span className="ct-eyebrow">{eyebrow}</span><h1>{title}</h1><p>{description}</p></div>
      <nav className="ct-tool-nav" aria-label="Content tools">
        <Link href="/ideas" data-testid="link-ideas-nav">Ideas</Link>
        <Link href="/flow" data-testid="link-flow-nav">Flow prompts</Link>
      </nav>
    </header>
    {children}
  </section>;
}

function ErrorNotice({ message }: { message: string }) {
  return message ? <p className="ct-error" role="alert" data-testid="status-content-tool-error">{message}</p> : null;
}

function IdeaCard({ idea, onUse, pending }: { idea: ContentIdea; onUse: (idea: ContentIdea) => void; pending: boolean }) {
  return <article className="ct-card ct-idea-card" data-testid={`card-content-idea-${idea.id}`}>
    <div className="ct-card-top"><span className="ct-tag">{idea.niche} · {idea.country}</span><span className="ct-score">{idea.viralScoreEstimate}<small> / 100 estimate</small></span></div>
    <h2>{idea.topic}</h2>
    <blockquote>{idea.hook}</blockquote>
    <p>{idea.captionIdea}</p>
    <details><summary data-testid={`summary-idea-visual-${idea.id}`}>Visual direction</summary><p>{idea.flowPrompt}</p></details>
    <button type="button" className="ct-button ct-button-primary" onClick={() => onUse(idea)} disabled={pending} data-testid={`button-use-idea-${idea.id}`}>
      {pending ? 'Preparing…' : 'Use this idea'} <ArrowRight size={15} />
    </button>
  </article>;
}

export function IdeasPage() {
  const queryClient = useQueryClient();
  const [, setLocation] = useLocation();
  const ideasQuery = useListIdeas({ query: { queryKey: getListIdeasQueryKey() }, request: cookieRequest });
  const generate = useGenerateIdeas({ request: cookieRequest });
  const useIdea = useUseIdea({ request: cookieRequest });
  const [niche, setNiche] = useState('');
  const [country, setCountry] = useState('Uganda');
  const [message, setMessage] = useState('');

  const createIdeas = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setMessage('');
    generate.mutate({ data: { niche: niche.trim(), country: country.trim() } }, {
      onSuccess: () => { void queryClient.invalidateQueries({ queryKey: getListIdeasQueryKey() }); },
      onError: (error) => setMessage(error instanceof Error ? error.message : 'Ideas could not be generated. Try again.'),
    });
  };
  const selectIdea = (idea: ContentIdea) => {
    setMessage('');
    useIdea.mutate({ id: idea.id }, {
      onSuccess: (used) => {
        try {
          window.sessionStorage.setItem('acs:content-idea', JSON.stringify({
            topic: used.topic, captionIdea: used.captionIdea, hook: used.hook, flowPrompt: used.flowPrompt,
          }));
        } catch { setMessage('Idea saved, but this browser could not prepare the create form.'); return; }
        void queryClient.invalidateQueries({ queryKey: getListIdeasQueryKey() });
        setLocation('/create');
      },
      onError: (error) => setMessage(error instanceof Error ? error.message : 'This idea could not be opened.'),
    });
  };
  const ideas = ideasQuery.data?.ideas || [];

  return <ToolFrame eyebrow="CONTENT TOOLS / 01" title="Find your next good idea" description="A useful starting point for the stories your customers want to hear.">
    <form className="ct-form ct-idea-form" onSubmit={createIdeas}>
      <label>What do you do?<input className="field" value={niche} onChange={(event) => setNiche(event.target.value)} minLength={2} maxLength={120} required placeholder="e.g. tailoring, beauty, food" data-testid="input-idea-niche" /></label>
      <label>Country<input className="field" value={country} onChange={(event) => setCountry(event.target.value)} minLength={2} maxLength={100} required placeholder="Country" data-testid="input-idea-country" /></label>
      <button className="ct-button ct-button-primary" type="submit" disabled={generate.isPending} data-testid="button-generate-ideas">
        <Sparkles size={15} />{generate.isPending ? 'Finding ideas…' : 'Generate 30 ideas'}
      </button>
    </form>
    <ErrorNotice message={message} />
    <div className="ct-list-heading"><div><span className="ct-eyebrow">SAVED IDEAS</span><h2>Your idea shelf</h2></div><span>{ideas.length} saved</span></div>
    {ideasQuery.isLoading ? <div className="ct-grid">{[0, 1, 2].map((n) => <div className="ct-card ct-skeleton" key={n} />)}</div>
      : ideasQuery.isError ? <div className="ct-empty"><strong>Ideas did not load</strong><p>Your saved ideas are still here. Try loading them again.</p><button className="ct-button ct-button-secondary" onClick={() => void ideasQuery.refetch()} data-testid="button-retry-ideas"><RefreshCw size={14} /> Retry</button></div>
        : ideas.length ? <div className="ct-grid">{ideas.map((idea) => <IdeaCard key={idea.id} idea={idea} onUse={selectIdea} pending={useIdea.isPending} />)}</div>
          : <div className="ct-empty"><strong>Start with your business</strong><p>Choose a niche and country above to save your first set of ideas.</p></div>}
    <p className="ct-footnote">Virality scores are estimates, not reach predictions. Your judgement and local context come first.</p>
  </ToolFrame>;
}

function FlowPromptCard({ prompt, onCopy, copied }: { prompt: FlowPrompt; onCopy: (text: string) => void; copied: boolean }) {
  return <article className="ct-card ct-flow-card" data-testid={`card-flow-prompt-${prompt.id}`}>
    <div className="ct-card-top"><span className="ct-tag">{prompt.style.replaceAll('_', ' ')}</span><span className="ct-date">{new Date(prompt.createdAt).toLocaleDateString()}</span></div>
    <span className="ct-small-label">YOUR STARTING POINT</span><p className="ct-original">{prompt.originalPrompt}</p>
    <span className="ct-small-label">ENHANCED PROMPT</span><p className="ct-prompt-text">{prompt.enhancedPrompt}</p>
    <button type="button" className="ct-button ct-button-secondary" onClick={() => onCopy(prompt.enhancedPrompt)} data-testid={`button-copy-flow-${prompt.id}`}>
      {copied ? <Check size={14} /> : <Clipboard size={14} />}{copied ? 'Copied' : 'Copy prompt'}
    </button>
  </article>;
}

export function FlowPromptsPage() {
  const queryClient = useQueryClient();
  const promptsQuery = useListFlowPrompts({ query: { queryKey: getListFlowPromptsQueryKey() }, request: cookieRequest });
  const generate = useGenerateFlowPrompts({ request: cookieRequest });
  const [originalPrompt, setOriginalPrompt] = useState('');
  const [style, setStyle] = useState<'cinematic' | 'anime' | 'realistic' | 'comedy' | 'product_ad'>('realistic');
  const [copiedId, setCopiedId] = useState('');
  const [message, setMessage] = useState('');
  const prompts = promptsQuery.data?.prompts || [];

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setMessage('');
    generate.mutate({ data: { originalPrompt: originalPrompt.trim(), style } }, {
      onSuccess: () => { void queryClient.invalidateQueries({ queryKey: getListFlowPromptsQueryKey() }); },
      onError: (error) => setMessage(error instanceof Error ? error.message : 'Prompts could not be generated.'),
    });
  };
  const copy = async (id: string, value: string) => {
    try { await navigator.clipboard.writeText(value); setCopiedId(id); window.setTimeout(() => setCopiedId(''), 1800); }
    catch { setMessage('Clipboard access is unavailable. Select and copy the prompt text instead.'); }
  };

  return <ToolFrame eyebrow="CONTENT TOOLS / 02" title="Build a Flow prompt" description="Shape a clear visual brief for a short, on-brand video.">
    <form className="ct-form ct-flow-form" onSubmit={submit}>
      <label className="ct-prompt-input">Describe what you want to see<textarea className="field" required minLength={4} maxLength={1000} rows={4} value={originalPrompt} onChange={(event) => setOriginalPrompt(event.target.value)} placeholder="A close-up of a maker finishing a handwoven basket in a bright Kampala workshop…" data-testid="input-flow-original-prompt" /></label>
      <label>Visual style<select className="field" value={style} onChange={(event) => setStyle(event.target.value as typeof style)} data-testid="select-flow-style"><option value="realistic">Realistic</option><option value="cinematic">Cinematic</option><option value="comedy">Comedy</option><option value="anime">Anime</option><option value="product_ad">Product advert</option></select></label>
      <button className="ct-button ct-button-primary" type="submit" disabled={generate.isPending} data-testid="button-generate-flow-prompts"><Sparkles size={15} />{generate.isPending ? 'Shaping prompts…' : 'Create 3 prompts'}</button>
    </form>
    <aside className="ct-flow-note"><strong>Google Flow is a separate step.</strong><span>Copy a prompt, then paste it into Google Flow to create your video.</span><a href="https://labs.google/fx/tools/flow" target="_blank" rel="noreferrer" className="ct-button ct-button-secondary" data-testid="link-open-google-flow">Open Google Flow <ExternalLink size={14} /></a></aside>
    <ErrorNotice message={message} />
    <div className="ct-list-heading"><div><span className="ct-eyebrow">SAVED PROMPTS</span><h2>Your prompt library</h2></div><span>{prompts.length} saved</span></div>
    {promptsQuery.isLoading ? <div className="ct-grid">{[0, 1, 2].map((n) => <div className="ct-card ct-skeleton" key={n} />)}</div>
      : promptsQuery.isError ? <div className="ct-empty"><strong>Prompts did not load</strong><p>Your saved prompt library is temporarily unavailable.</p><button className="ct-button ct-button-secondary" onClick={() => void promptsQuery.refetch()} data-testid="button-retry-flow-prompts"><RefreshCw size={14} /> Retry</button></div>
        : prompts.length ? <div className="ct-grid">{prompts.map((prompt) => <FlowPromptCard key={prompt.id} prompt={prompt} copied={copiedId === prompt.id} onCopy={(value) => void copy(prompt.id, value)} />)}</div>
          : <div className="ct-empty"><strong>Nothing in the library yet</strong><p>Your three generated prompts will be saved here for the next video.</p></div>}
  </ToolFrame>;
}

function VariantCard({ variant, onDraft, pending, copied, onCopy, notice }: { variant: RepurposeVariant; onDraft: (variantId: string) => void; pending: boolean; copied: boolean; onCopy: () => void; notice: string }) {
  return <article className="ct-card ct-variant-card" data-testid={`card-repurpose-variant-${variant.id}`}>
    <div className="ct-card-top"><span className="ct-tag">{variant.format}</span><span className="ct-tag ct-platform">{variant.platform}</span></div>
    <p className="ct-variant-caption">{variant.caption}</p>
    {variant.hashtags.length > 0 && <p className="ct-hashtags">{variant.hashtags.join(' ')}</p>}
    <div className="ct-variant-actions"><button type="button" className="ct-button ct-button-secondary" onClick={onCopy} data-testid={`button-copy-variant-${variant.id}`}>{copied ? <Check size={14} /> : <Clipboard size={14} />}{copied ? 'Copied' : 'Copy'}</button>
      <button type="button" className="ct-button ct-button-primary" onClick={() => onDraft(variant.id)} disabled={pending} data-testid={`button-save-variant-${variant.id}`}>Save as draft <ArrowRight size={14} /></button></div>
    {notice && <small className="ct-success" role="status">{notice}</small>}
  </article>;
}

export function RepurposePage() {
  const params = useParams<{ postId: string }>();
  const queryClient = useQueryClient();
  const repurpose = useRepurposePost({ request: cookieRequest });
  const createDraft = useCreateRepurposedDraft({ request: cookieRequest });
  const [variants, setVariants] = useState<RepurposeVariant[]>([]);
  const [message, setMessage] = useState('');
  const [savedId, setSavedId] = useState('');
  const [copiedId, setCopiedId] = useState('');
  const postId = params.postId || '';
  const generate = () => {
    if (!postId) return;
    setMessage('');
    repurpose.mutate({ id: postId }, {
      onSuccess: (result) => { setVariants(result.variants); setSavedId(''); void queryClient.invalidateQueries(); },
      onError: (error) => setMessage(error instanceof Error ? error.message : 'Repurposed versions could not be created.'),
    });
  };
  const saveDraft = (variantId: string) => {
    setMessage('');
    createDraft.mutate({ variantId }, {
      onSuccess: (draft) => {
        setSavedId(variantId);
        void queryClient.invalidateQueries();
        setMessage(`Draft created for human review: ${draft.title || 'Repurposed post'}.`);
      },
      onError: (error) => setMessage(error instanceof Error ? error.message : 'Draft could not be saved.'),
    });
  };
  const copy = async (variant: RepurposeVariant) => {
    try {
      await navigator.clipboard.writeText(`${variant.caption}\n\n${variant.hashtags.join(' ')}`);
      setCopiedId(variant.id);
    } catch { setMessage('Clipboard access is unavailable. Select and copy the caption instead.'); }
  };

  return <ToolFrame eyebrow="CONTENT TOOLS / 03" title="Give a good post another life" description="Create platform-ready versions from a post you have already written.">
    <section className="ct-repurpose-intro">
      <div><span className="ct-eyebrow">SOURCE POST</span><strong>{postId ? `Post ${postId.slice(0, 10)}` : 'Post not found'}</strong><p>Generate twelve variations across formats and platforms. Every saved version becomes a DRAFT for your review.</p></div>
      <button className="ct-button ct-button-primary" type="button" onClick={generate} disabled={!postId || repurpose.isPending} data-testid="button-generate-repurpose">{repurpose.isPending ? 'Creating versions…' : variants.length ? 'Generate again' : 'Create 12 versions'} <RefreshCw size={14} /></button>
    </section>
    <ErrorNotice message={message} />
    {repurpose.isPending && <div className="ct-grid">{[0, 1, 2].map((n) => <div className="ct-card ct-skeleton" key={n} />)}</div>}
    {!repurpose.isPending && variants.length > 0 && <div className="ct-list-heading"><div><span className="ct-eyebrow">READY TO REVIEW</span><h2>Twelve saved variants</h2></div><span>{variants.length} versions</span></div>}
    <div className="ct-grid">{variants.map((variant) => <VariantCard key={variant.id} variant={variant} pending={createDraft.isPending} copied={copiedId === variant.id} onCopy={() => void copy(variant)} onDraft={saveDraft} notice={savedId === variant.id ? message : ''} />)}</div>
    {variants.length === 0 && !repurpose.isPending && <div className="ct-empty"><strong>One post, more ways to share</strong><p>Start to create twelve saved variants. Choose the ones that fit, then save them as drafts for human review.</p></div>}
    <p className="ct-footnote">Saved variants are drafts only. Nothing is scheduled or approved automatically.</p>
  </ToolFrame>;
}
