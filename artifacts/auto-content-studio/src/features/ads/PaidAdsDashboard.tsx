import { useMemo, useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Link } from 'wouter';
import {
  AlertTriangle, ArrowRight, Check, ChevronDown, ImagePlus, LoaderCircle,
  Megaphone, RefreshCw, ShieldCheck, Sparkles, WandSparkles,
} from 'lucide-react';
import {
  getGetDashboardContentQueryKey, getGetPlusAccessQueryKey,
  getListPaidCampaignsQueryKey, useBoostScheduledPost, useCreatePaidCampaign,
  useGeneratePaidCreative, useGetDashboardContent, useGetPlusAccess,
  useListPaidCampaigns, useUpdatePaidCampaign,
} from '@workspace/api-client-react';
import type { MediaAssetItem, PaidCampaign, PaidCreativeResult, PostItem } from '@workspace/api-client-react';
import { MediaLibraryPanel } from '@/features/media/MediaLibraryPanel';
import './paid-ads.css';

const cookieRequest = { credentials: 'include' as RequestCredentials };
type Platform = 'google' | 'meta' | 'tiktok';
type CreativeMode = 'creative' | 'image_to_ad';
type CampaignDraftForm = {
  platform: Platform;
  objective: string;
  budget: string;
  location: string;
  audience: string;
  campaignName: string;
};
type MetricEdit = { clicks: string; spend: string; status: PaidCampaign['status'] };
type UnknownRecord = Record<string, unknown>;

const objectives: Record<Platform, string[]> = {
  google: ['Traffic', 'Sales', 'Followers'],
  meta: ['Sales', 'Leads', 'Followers'],
  tiktok: ['Spark draft'],
};
const platformNames: Record<Platform, string> = {
  google: 'Google Ads',
  meta: 'Meta Ads',
  tiktok: 'TikTok Ads',
};

function record(value: unknown): UnknownRecord {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as UnknownRecord : {};
}

function firstText(source: unknown, keys: string[]): string {
  const data = record(source);
  for (const key of keys) {
    const value = data[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return '';
}

function textList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.map((item) => typeof item === 'string' ? item.trim() : firstText(item, ['headline', 'title', 'description', 'text']))
    .filter(Boolean);
}

function creativeFields(source: unknown, pattern: RegExp): string[] {
  return Object.entries(record(source))
    .filter(([key, value]) => pattern.test(key) && typeof value === 'string' && value.trim())
    .map(([, value]) => (value as string).trim());
}

function errorText(error: unknown, fallback: string) {
  if (error && typeof error === 'object') {
    const value = error as { message?: string; data?: { message?: string; error?: string } };
    return value.data?.message || value.data?.error || value.message || fallback;
  }
  return fallback;
}

function money(cents: number) {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(cents / 100);
}

function campaignCreative(result: PaidCreativeResult | null) {
  return result?.creative ?? {};
}

function DraftPreview({ platform, creative }: { platform: Platform; creative: UnknownRecord }) {
  const headline = firstText(creative, ['headline', 'title', 'headline1']);
  const description = firstText(creative, ['description', 'description1', 'body']);
  const primaryText = firstText(creative, ['primaryText', 'primary_text', 'text', 'caption']);
  const cta = firstText(creative, ['cta', 'callToAction', 'call_to_action', 'ctaText']);
  const hook = firstText(creative, ['hook', 'openingHook', 'opening_hook']);
  const caption = firstText(creative, ['caption', 'primaryText', 'text']);

  if (platform === 'google') {
    const headlines = [...textList(creative.headlines), ...creativeFields(creative, /^headline\d*$/i)].filter((item, index, all) => all.indexOf(item) === index);
    const descriptions = [...textList(creative.descriptions), ...creativeFields(creative, /^description\d*$/i)].filter((item, index, all) => all.indexOf(item) === index);
    const visibleHeadlines = headlines.length ? headlines.slice(0, 3) : [headline];
    const visibleDescriptions = descriptions.length ? descriptions.slice(0, 2) : [description];
    return <div className="ads-preview-grid">
      <article className="ads-preview-card ads-search-preview">
        <span className="ads-preview-label">Search variant</span>
        {(visibleHeadlines.filter(Boolean).length ? visibleHeadlines : ['No generated headline yet']).map((text, index) =>
          <p className={`ads-google-headline${text.length > 30 ? ' is-over-limit' : ''}`} key={`headline-${index}`}>{text || 'No generated headline yet'}<small>{text.length}/30</small></p>)}
        {(visibleDescriptions.filter(Boolean).length ? visibleDescriptions : ['No generated description yet']).map((text, index) =>
          <p className={`ads-google-description${text.length > 90 ? ' is-over-limit' : ''}`} key={`description-${index}`}>{text || 'No generated description yet'}<small>{text.length}/90</small></p>)}
      </article>
      <article className="ads-preview-card ads-display-preview">
        <span className="ads-preview-label">Display variant</span>
        <strong>{headline || 'Generated headline will appear here'}</strong>
        <p>{description || 'Generated description will appear here'}</p>
        {cta && <span className="ads-cta-chip">{cta}</span>}
      </article>
    </div>;
  }

  if (platform === 'meta') return <article className="ads-preview-card ads-meta-preview">
    <span className="ads-preview-label">Meta draft preview</span>
    <p>{primaryText || 'Generated primary text will appear here'}</p>
    <strong>{headline || 'Generated headline will appear here'}</strong>
    <span className="ads-cta-chip">{cta || 'CTA not provided'}</span>
  </article>;

  return <article className="ads-preview-card ads-tiktok-preview">
    <span className="ads-preview-label">TikTok Spark draft preview</span>
    <strong>{hook || 'Generated hook will appear here'}</strong>
    <p>{caption || 'Generated caption will appear here'}</p>
    {cta && <span className="ads-cta-chip">{cta}</span>}
  </article>;
}

function ImageAdResult({ result }: { result: PaidCreativeResult }) {
  const creative = record(result.creative);
  const options = Array.isArray(creative.options) ? creative.options.map(record) : [];
  const headlineOptions = textList(creative.headlineOptions ?? creative.headlines);
  const descriptionOptions = textList(creative.descriptionOptions ?? creative.descriptions);
  const cta = firstText(creative, ['cta', 'callToAction', 'call_to_action', 'ctaText']);
  const suggestedAudience = firstText(creative, ['targetAudienceSuggestion', 'suggestedAudience', 'suggested_audience', 'audience']);
  const bestPlatform = firstText(creative, ['bestPlatform', 'best_platform', 'platform']);
  return <section className="ads-image-results" aria-labelledby="ads-image-results-title" data-testid="panel-image-ad-results">
    <div className="ads-section-title"><div><span className="ads-overline">IMAGE-TO-AD OUTPUT</span><h3 id="ads-image-results-title">Suggestions from your selected image</h3></div><span className="ads-draft-pill">Draft only</span></div>
    <div className="ads-option-list">
      {[0, 1, 2].map((index) => {
        const option = options[index] || {};
        const headline = firstText(option, ['headline', 'title']) || headlineOptions[index] || '';
        const description = firstText(option, ['description', 'body']) || descriptionOptions[index] || '';
        return <article className="ads-option" key={index}>
          <span>OPTION 0{index + 1}</span>
          <strong>{headline || 'Not supplied by generation'}</strong>
          <p>{description || 'Not supplied by generation'}</p>
        </article>;
      })}
    </div>
    <div className="ads-result-facts">
      <div><span>Call to action</span><strong>{cta || 'Not supplied by generation'}</strong></div>
      <div><span>Suggested audience</span><strong>{suggestedAudience || 'Not supplied by generation'}</strong></div>
      <div><span>Best platform</span><strong>{bestPlatform || 'Not supplied by generation'}</strong></div>
      <div><span>Image description</span><strong>{result.imageAnalysis || 'No image description was returned.'}</strong></div>
      <div className="ads-estimate-note">
        <span>Estimate note</span>
        <strong>{result.estimateNote || (result.estimatedReach !== null ? `Rough illustrative estimate: ${result.estimatedReach.toLocaleString()} people. This is not a platform forecast.` : 'No estimate note was returned.')}</strong>
      </div>
    </div>
  </section>;
}

function FreePlanGate({ posts, accounts }: { posts: number; accounts: number }) {
  return <section className="ads-gate" aria-labelledby="ads-gate-title" data-testid="panel-plus-upgrade">
    <span className="ads-gate-icon"><ShieldCheck size={23} /></span>
    <span className="ads-overline">PLUS WORKSPACE</span>
    <h2 id="ads-gate-title">Ad drafts are part of Plus</h2>
    <p>Upgrade to create Google Ads, Meta Ads, and TikTok Ads drafts. Joining a waitlist does not unlock ad tools.</p>
    <div className="ads-free-plan">
      <div><span>Connected accounts</span><strong>{accounts} / 3</strong></div>
      <div className="ads-meter"><i style={{ width: `${Math.min(100, Math.max(0, accounts / 3 * 100))}%` }} /></div>
      <div><span>Posts this month</span><strong>{posts} / 10</strong></div>
      <div className="ads-meter"><i style={{ width: `${Math.min(100, Math.max(0, posts / 10 * 100))}%` }} /></div>
      <p>Free plan: 3 connected accounts, 10 posts per month, watermark on, no ads.</p>
    </div>
    <Link href="/pricing" className="ads-button ads-button-primary" data-testid="link-upgrade-pricing">View Plus plans <ArrowRight size={15} /></Link>
  </section>;
}

function CampaignAnalytics({ campaigns, onRetry, loading, error }: {
  campaigns: PaidCampaign[];
  onRetry: () => void;
  loading: boolean;
  error: boolean;
}) {
  const queryClient = useQueryClient();
  const updateCampaign = useUpdatePaidCampaign({ request: cookieRequest });
  const [edits, setEdits] = useState<Record<string, MetricEdit>>({});
  const [notice, setNotice] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const totalSpend = campaigns.reduce((sum, campaign) => sum + campaign.spendCents, 0);
  const totalClicks = campaigns.reduce((sum, campaign) => sum + campaign.clicks, 0);
  const editFor = (campaign: PaidCampaign): MetricEdit => edits[campaign.id] || {
    clicks: String(campaign.clicks),
    spend: (campaign.spendCents / 100).toFixed(2),
    status: campaign.status,
  };
  const saveMetrics = (campaign: PaidCampaign) => {
    const edit = editFor(campaign);
    const clicks = Number(edit.clicks);
    const spendCents = Math.round(Number(edit.spend) * 100);
    if (!Number.isInteger(clicks) || clicks < 0 || !Number.isFinite(spendCents) || spendCents < 0) {
      setErrorMessage('Enter clicks and spend as zero or a positive number.');
      setNotice('');
      return;
    }
    setErrorMessage('');
    setNotice('');
    updateCampaign.mutate({ id: campaign.id, data: { clicks, spendCents, status: edit.status } }, {
      onSuccess: async () => {
        setNotice(`Metrics updated for ${campaign.campaignName}.`);
        setEdits((current) => { const next = { ...current }; delete next[campaign.id]; return next; });
        await queryClient.invalidateQueries({ queryKey: getListPaidCampaignsQueryKey() });
      },
      onError: (cause) => setErrorMessage(errorText(cause, 'Campaign metrics could not be updated.')),
    });
  };

  return <section className="ads-panel" aria-labelledby="ads-analytics-title" data-testid="section-campaign-analytics">
    <div className="ads-section-title">
      <div><span className="ads-overline">CAMPAIGN RECORD</span><h2 id="ads-analytics-title">Draft analytics</h2></div>
      <button className="ads-icon-button" type="button" onClick={onRetry} aria-label="Refresh campaign list" data-testid="button-refresh-campaigns"><RefreshCw size={15} /></button>
    </div>
    <div className="ads-metrics-summary">
      <div><span>Total recorded spend</span><strong>{money(totalSpend)}</strong><small>Manual campaign records</small></div>
      <div><span>Total recorded clicks</span><strong>{totalClicks.toLocaleString()}</strong><small>Entered by your team</small></div>
    </div>
    {notice && <p className="ads-alert ads-success" role="status" data-testid="status-metrics-success"><Check size={15} />{notice}</p>}
    {errorMessage && <p className="ads-alert ads-error" role="alert" data-testid="status-metrics-error">{errorMessage}</p>}
    {loading ? <div className="ads-table-skeleton" role="status" aria-label="Loading campaign analytics"><i /><i /><i /></div>
      : error ? <div className="ads-inline-error" role="alert"><span>No campaigns yet - create your first campaign. Retry if you expected saved campaigns.</span><button type="button" onClick={onRetry} className="ads-button ads-button-secondary">Retry</button></div>
        : !campaigns.length ? <div className="ads-empty"><Megaphone size={19} /><strong>No saved drafts yet</strong><p>Generate and save a campaign draft to start keeping a private record here.</p></div>
          : <div className="ads-table-scroll">
            <table className="ads-campaign-table">
              <thead><tr><th scope="col">Campaign</th><th scope="col">Platform</th><th scope="col">Status</th><th scope="col">Budget / day</th><th scope="col">Clicks</th><th scope="col">Spend</th><th scope="col"><span className="ads-visually-hidden">Update metrics</span></th></tr></thead>
              <tbody>{campaigns.map((campaign) => {
                const edit = editFor(campaign);
                return <tr key={campaign.id} data-testid={`row-campaign-${campaign.id}`}>
                  <th scope="row"><strong>{campaign.campaignName}</strong><small>Not launched</small></th>
                  <td>{platformNames[campaign.platform]}</td>
                  <td><span className={`ads-status ads-status-${campaign.status}`}>{campaign.status}</span></td>
                  <td>{money(campaign.dailyBudgetCents)}</td>
                  <td><label className="ads-visually-hidden" htmlFor={`clicks-${campaign.id}`}>Recorded clicks for {campaign.campaignName}</label><input id={`clicks-${campaign.id}`} data-testid={`input-clicks-${campaign.id}`} className="ads-metric-input" type="number" min="0" step="1" value={edit.clicks} onChange={(event) => setEdits((current) => ({ ...current, [campaign.id]: { ...edit, clicks: event.target.value } }))} /></td>
                  <td><label className="ads-visually-hidden" htmlFor={`spend-${campaign.id}`}>Recorded spend in USD for {campaign.campaignName}</label><input id={`spend-${campaign.id}`} data-testid={`input-spend-${campaign.id}`} className="ads-metric-input" type="number" min="0" step="0.01" value={edit.spend} onChange={(event) => setEdits((current) => ({ ...current, [campaign.id]: { ...edit, spend: event.target.value } }))} /></td>
                  <td className="ads-row-actions">
                    <label className="ads-visually-hidden" htmlFor={`status-${campaign.id}`}>Status for {campaign.campaignName}</label>
                    <select id={`status-${campaign.id}`} data-testid={`select-status-${campaign.id}`} className="ads-status-select" value={edit.status} onChange={(event) => setEdits((current) => ({ ...current, [campaign.id]: { ...edit, status: event.target.value as PaidCampaign['status'] } }))}>
                      <option value="draft">draft</option><option value="active">active</option><option value="paused">paused</option>
                    </select>
                    <button type="button" className="ads-button ads-button-small" disabled={updateCampaign.isPending} onClick={() => saveMetrics(campaign)} data-testid={`button-update-metrics-${campaign.id}`}>{updateCampaign.isPending ? 'Saving' : 'Save'}</button>
                  </td>
                </tr>;
              })}</tbody>
            </table>
          </div>}
    <p className="ads-table-note">Clicks and spend shown here are owner-entered records, not live platform reporting.</p>
  </section>;
}

export function PaidAdsDashboard() {
  const queryClient = useQueryClient();
  const access = useGetPlusAccess({ query: { queryKey: getGetPlusAccessQueryKey(), retry: false }, request: cookieRequest });
  const isPlus = access.data?.isPlus === true;
  const campaigns = useListPaidCampaigns({
    query: { queryKey: getListPaidCampaignsQueryKey(), enabled: isPlus, retry: false },
    request: cookieRequest,
  });
  const scheduledContent = useGetDashboardContent(undefined, {
    query: { queryKey: getGetDashboardContentQueryKey(), enabled: isPlus, retry: false },
    request: cookieRequest,
  });
  const generateCreative = useGeneratePaidCreative({ request: cookieRequest });
  const createCampaign = useCreatePaidCampaign({ request: cookieRequest });
  const boostPost = useBoostScheduledPost({ request: cookieRequest });
  const [form, setForm] = useState<CampaignDraftForm>({
    platform: 'google', objective: 'Traffic', budget: '5.00', location: '', audience: '', campaignName: '',
  });
  const [generated, setGenerated] = useState<PaidCreativeResult | null>(null);
  const [generatedMode, setGeneratedMode] = useState<CreativeMode>('creative');
  const [selectedMedia, setSelectedMedia] = useState<MediaAssetItem | null>(null);
  const [showMedia, setShowMedia] = useState(false);
  const [formNotice, setFormNotice] = useState('');
  const [formError, setFormError] = useState('');
  const [copyNotice, setCopyNotice] = useState('');
  const [boostPostId, setBoostPostId] = useState('');
  const [boostPlatform] = useState<'meta'>('meta');
  const [boostBudget, setBoostBudget] = useState('5.00');
  const [boostNotice, setBoostNotice] = useState('');
  const [boostError, setBoostError] = useState('');

  const scheduledPosts = useMemo(() => (scheduledContent.data?.posts || []).filter((post: PostItem) =>
    post.status === 'SCHEDULED' && (post.platforms.includes('facebook') || post.platforms.includes('instagram') || post.platforms.includes('tiktok')),
  ), [scheduledContent.data?.posts]);
  const campaignRows = campaigns.data || [];
  const currentCreative = campaignCreative(generated);
  const googleTextInvalid = form.platform === 'google' && (
    [...textList(currentCreative.headlines), ...creativeFields(currentCreative, /^headline\d*$/i)].some((item) => item.length > 30) ||
    [...textList(currentCreative.descriptions), ...creativeFields(currentCreative, /^description\d*$/i)].some((item) => item.length > 90)
  );
  const copyGoogleDraft = async () => {
    setCopyNotice('');
    try {
      await navigator.clipboard.writeText(JSON.stringify(currentCreative, null, 2));
      setCopyNotice('Draft text copied. Paste it into Google Ads yourself, then review policy, targeting, and billing there.');
    } catch {
      setCopyNotice('Clipboard access is unavailable. You can review the preview and copy its text manually; this page cannot launch an ad.');
    }
  };

  const changePlatform = (platform: Platform) => {
    setForm((current) => ({ ...current, platform, objective: objectives[platform][0] }));
    setGenerated(null);
    setFormNotice('');
    setFormError('');
  };
  const buildCreative = (event: FormEvent<HTMLFormElement>, mode: CreativeMode) => {
    event.preventDefault();
    setFormError('');
    setFormNotice('');
    const budget = Number(form.budget);
    if (!Number.isFinite(budget) || budget < 1) {
      setFormError('Set a daily budget of at least $1.00. This is a draft budget only and will not be spent here.');
      return;
    }
    if (mode === 'image_to_ad' && !selectedMedia) {
      setFormError('Choose an image from your private media library first.');
      return;
    }
    generateCreative.mutate({ data: {
      platform: form.platform,
      objective: form.objective,
      dailyBudgetCents: Math.round(budget * 100),
      location: form.location.trim(),
      targetAudience: form.audience.trim(),
      ...(mode === 'image_to_ad' && selectedMedia ? { mediaAssetId: selectedMedia.id } : {}),
      mode,
    } }, {
      onSuccess: (result) => {
        setGenerated(result);
        setGeneratedMode(mode);
        if (!result.configured) setFormNotice('The free AI provider is not configured. No creative was generated.');
        else setFormNotice('Draft suggestions are ready for your review. Nothing has launched.');
      },
      onError: (cause) => setFormError(errorText(cause, 'Creative suggestions could not be generated.')),
    });
  };
  const saveDraft = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError('');
    setFormNotice('');
    const budget = Number(form.budget);
    if (!generated?.configured || googleTextInvalid) {
      setFormError(googleTextInvalid ? 'Google Ads text is over the platform character limits. Regenerate a compliant draft before saving.' : 'Generate a configured creative before saving a campaign.');
      return;
    }
    if (form.campaignName.trim().length < 2) {
      setFormError('Enter a campaign name with at least two characters.');
      return;
    }
    createCampaign.mutate({ data: {
      campaignName: form.campaignName.trim(),
      platform: form.platform,
      objective: form.objective,
      dailyBudgetCents: Math.round(budget * 100),
      location: form.location.trim(),
      targetAudience: form.audience.trim(),
      creative: generated.creative,
      ...(selectedMedia ? { mediaAssetId: selectedMedia.id } : {}),
    } }, {
      onSuccess: async (saved) => {
        await queryClient.invalidateQueries({ queryKey: getListPaidCampaignsQueryKey() });
        setFormNotice(`${saved.campaignName} saved as a draft. It has not been launched.`);
        setGenerated(null);
        setForm((current) => ({ ...current, campaignName: '' }));
      },
      onError: (cause) => setFormError(errorText(cause, 'Campaign draft could not be saved.')),
    });
  };
  const boostScheduled = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBoostError('');
    setBoostNotice('');
    const post = scheduledPosts.find((item: PostItem) => item.id === boostPostId);
    const budget = Number(boostBudget);
    if (!post) {
      setBoostError('Choose an existing scheduled post.');
      return;
    }
    if (!Number.isFinite(budget) || budget < 1) {
      setBoostError('Set a daily budget of at least $1.00. This request creates a draft only.');
      return;
    }
    boostPost.mutate({ data: { postId: post.id, platform: boostPlatform, dailyBudgetCents: Math.round(budget * 100) } }, {
      onSuccess: async (campaign) => {
        await queryClient.invalidateQueries({ queryKey: getListPaidCampaignsQueryKey() });
        setBoostNotice(`${campaign.campaignName} saved as a draft. No ad has launched and no budget was spent.`);
        setBoostPostId('');
      },
      onError: (cause) => setBoostError(errorText(cause, 'Scheduled post could not be prepared as a draft.')),
    });
  };

  if (access.isLoading) return <main className="ads-page" data-testid="page-paid-ads"><div className="ads-loading" role="status" aria-label="Loading Plus access"><i /><i /><i /></div></main>;
  if (access.isError || !access.data) return <main className="ads-page" data-testid="page-paid-ads"><div className="ads-inline-error" role="alert"><span>Plus access could not be checked. Ad tools remain unavailable until access is confirmed.</span><button type="button" className="ads-button ads-button-secondary" onClick={() => void access.refetch()}>Retry</button></div></main>;

  return <main className="ads-page" data-testid="page-paid-ads">
    <header className="ads-page-heading">
      <div><span className="ads-overline">AUTO CONTENT STUDIO / PLUS</span><h1>Ads workspace</h1><p>Prepare truthful ad drafts for your business. Review every suggestion before using it elsewhere.</p></div>
      <span className="ads-safety-mark"><ShieldCheck size={15} /> No ads launched here</span>
    </header>
    {!isPlus ? <FreePlanGate posts={access.data.postsThisMonth} accounts={access.data.connectedAccounts} /> : <>
      <section className="ads-safety-banner" role="note"><AlertTriangle size={17} /><p><strong>Drafts only.</strong> Saving does not connect to an ad platform, launch a campaign, or spend budget. Google Ads launch guidance is copy-to-launch only.</p></section>
      {campaigns.isError && <div className="ads-inline-error" role="alert"><span>No campaigns yet. You can still prepare a draft; retry if you expected saved campaigns.</span><button type="button" className="ads-button ads-button-secondary" onClick={() => void campaigns.refetch()}>Retry</button></div>}

      <div className="ads-workspace-grid">
        <section className="ads-panel ads-builder-panel" aria-labelledby="ads-builder-title">
          <div className="ads-section-title"><div><span className="ads-overline">FREE-AI DRAFTS</span><h2 id="ads-builder-title">Build a campaign draft</h2></div><WandSparkles size={18} /></div>
          <div className="ads-platform-tabs" role="tablist" aria-label="Choose an ad platform">
            {(['google', 'meta', 'tiktok'] as Platform[]).map((platform) => <button type="button" role="tab" aria-selected={form.platform === platform} className={form.platform === platform ? 'active' : ''} key={platform} onClick={() => changePlatform(platform)} data-testid={`tab-platform-${platform}`}>{platformNames[platform]}</button>)}
          </div>
          <form className="ads-form" onSubmit={(event) => buildCreative(event, 'creative')}>
            <div className="ads-form-row">
              <div className="ads-field"><label htmlFor="ads-objective">Goal</label><select id="ads-objective" data-testid="select-ads-objective" value={form.objective} onChange={(event) => setForm((current) => ({ ...current, objective: event.target.value }))}>{objectives[form.platform].map((objective) => <option key={objective} value={objective}>{objective}</option>)}</select></div>
              <div className="ads-field"><label htmlFor="ads-budget">Daily budget · USD</label><div className="ads-input-prefix"><span>$</span><input id="ads-budget" data-testid="input-ads-budget" type="number" min="1" step="0.01" required value={form.budget} onChange={(event) => setForm((current) => ({ ...current, budget: event.target.value }))} /></div><small>This is a draft setting, not a charge.</small></div>
            </div>
            <div className="ads-field"><label htmlFor="ads-location">Location</label><input id="ads-location" data-testid="input-ads-location" maxLength={120} value={form.location} onChange={(event) => setForm((current) => ({ ...current, location: event.target.value }))} placeholder="City, region, or country" /></div>
            <div className="ads-field"><label htmlFor="ads-audience">Audience</label><textarea id="ads-audience" data-testid="input-ads-audience" maxLength={500} rows={2} value={form.audience} onChange={(event) => setForm((current) => ({ ...current, audience: event.target.value }))} placeholder="Describe who this message is for, if known" /></div>
            <button className="ads-button ads-button-primary" type="submit" disabled={generateCreative.isPending} data-testid="button-generate-ad">
              {generateCreative.isPending ? <><LoaderCircle size={15} className="ads-spin" /> Generating draft…</> : <><Sparkles size={15} /> Generate with free AI</>}
            </button>
          </form>

          <div className="ads-media-picker">
            <button type="button" className="ads-media-toggle" aria-expanded={showMedia} onClick={() => setShowMedia((value) => !value)} data-testid="button-toggle-media-picker">
              <span><ImagePlus size={16} /> Private media library</span><ChevronDown size={16} className={showMedia ? 'is-open' : ''} />
            </button>
            {selectedMedia && <p className="ads-selected-media" role="status">Image selected for your next draft.</p>}
            {showMedia && <div className="ads-media-inner"><MediaLibraryPanel onSelect={(asset) => {
              if (!asset.mediaType.startsWith('image/')) {
                setFormError('Image-to-ad needs a photo, not a video.');
                return;
              }
              setSelectedMedia(asset);
              setFormError('');
              setFormNotice('Image selected. Use Image-to-ad to request image-based suggestions.');
            }} /></div>}
          </div>
          {form.platform === 'google' && <p className="ads-google-flow-status" data-testid="text-google-flow-status">
            Google Flow account: {access.data.googleFlowEmail || 'Not connected in this workspace. Google Ads drafts can still be copied manually.'}
          </p>}

          <form className="ads-image-form" onSubmit={(event) => buildCreative(event, 'image_to_ad')}>
            <button type="submit" className="ads-button ads-button-secondary" disabled={generateCreative.isPending || !selectedMedia} data-testid="button-generate-image-ad">
              {generateCreative.isPending ? 'Preparing image suggestions…' : 'Generate image-to-ad'}
            </button>
            {!selectedMedia && <small>Select an image from your private library to enable image-to-ad suggestions.</small>}
          </form>

          {generateCreative.isError && <p className="ads-alert ads-error" role="alert" data-testid="status-generation-error">{errorText(generateCreative.error, 'Creative suggestions could not be generated.')}</p>}
          {formError && <p className="ads-alert ads-error" role="alert" data-testid="status-ad-form-error">{formError}</p>}
          {formNotice && <p className="ads-alert ads-notice" role="status" data-testid="status-ad-form-notice">{formNotice}</p>}
          {generated?.configured && <>
            {generatedMode === 'image_to_ad' && <ImageAdResult result={generated} />}
            <div className="ads-generated-preview">
              <div className="ads-section-title"><div><span className="ads-overline">REVIEW BEFORE SAVING</span><h3>Platform preview</h3></div><span className="ads-draft-pill">Not launched</span></div>
              <DraftPreview platform={form.platform} creative={currentCreative} />
              {googleTextInvalid && <p className="ads-alert ads-error" role="alert">One or more Google Ads text fields exceed headline 30 or description 90 characters. Regenerate before saving.</p>}
              <div className="ads-launch-note"><ShieldCheck size={15} /><span>Google launch is copy-to-launch instructions only. No live launch or spend is available here.</span></div>
              {form.platform === 'google' && <div className="ads-google-copy">
                <p>To use this draft, copy its generated text into your own Google Ads account. Review targeting, platform policy, and billing before taking any action.</p>
                <button type="button" className="ads-button ads-button-secondary" onClick={() => void copyGoogleDraft()} data-testid="button-copy-google-draft">Copy Google draft text</button>
                {copyNotice && <small role="status" data-testid="status-google-copy">{copyNotice}</small>}
              </div>}
              <form className="ads-save-form" onSubmit={saveDraft}>
                <div className="ads-field"><label htmlFor="ads-campaign-name">Campaign name</label><input id="ads-campaign-name" data-testid="input-campaign-name" required minLength={2} maxLength={120} value={form.campaignName} onChange={(event) => setForm((current) => ({ ...current, campaignName: event.target.value }))} placeholder="Name this saved draft" /></div>
                <button type="submit" className="ads-button ads-button-primary" disabled={createCampaign.isPending || googleTextInvalid} data-testid="button-save-campaign">{createCampaign.isPending ? 'Saving draft…' : 'Save campaign draft'}</button>
                {createCampaign.isError && <p className="ads-alert ads-error" role="alert">{errorText(createCampaign.error, 'Campaign draft could not be saved.')}</p>}
              </form>
            </div>
          </>}
          {generated && !generated.configured && <div className="ads-inline-error" role="status">Free AI generation is not configured for this request. No draft creative was returned.</div>}
        </section>

        <aside className="ads-side-column">
          <section className="ads-panel ads-boost-panel" aria-labelledby="ads-boost-title">
            <div className="ads-section-title"><div><span className="ads-overline">SCHEDULED CONTENT</span><h2 id="ads-boost-title">Meta Boost Post</h2></div><Megaphone size={17} /></div>
            <p>Turn one existing scheduled post into an ad draft. This does not launch or spend.</p>
            {scheduledContent.isLoading ? <div className="ads-mini-skeleton" role="status" aria-label="Loading scheduled posts"><i /><i /></div>
              : scheduledContent.isError ? <div className="ads-inline-error ads-inline-error-small" role="alert"><span>Scheduled posts could not be loaded.</span><button type="button" className="ads-button ads-button-secondary" onClick={() => void scheduledContent.refetch()}>Retry</button></div>
                : <form className="ads-form" onSubmit={boostScheduled}>
                  <div className="ads-field"><label htmlFor="ads-boost-post">Scheduled post</label><select id="ads-boost-post" data-testid="select-scheduled-post" value={boostPostId} onChange={(event) => setBoostPostId(event.target.value)} required>
                    <option value="">Choose a scheduled post</option>
                    {scheduledPosts.map((post: PostItem) => <option key={post.id} value={post.id}>{post.title || post.caption || 'Scheduled post'} · {post.platforms.join(', ')}</option>)}
                  </select>{!scheduledPosts.length && <small>No scheduled posts available to boost.</small>}</div>
                  <div className="ads-form-row">
                    <div className="ads-field"><label htmlFor="ads-boost-platform">Draft platform</label><input id="ads-boost-platform" data-testid="select-boost-platform" value="Meta" readOnly /></div>
                    <div className="ads-field"><label htmlFor="ads-boost-budget">Daily budget · USD</label><div className="ads-input-prefix"><span>$</span><input id="ads-boost-budget" data-testid="input-boost-budget" type="number" min="1" step="0.01" value={boostBudget} onChange={(event) => setBoostBudget(event.target.value)} /></div></div>
                  </div>
                  <button type="submit" className="ads-button ads-button-secondary" disabled={boostPost.isPending || !scheduledPosts.length} data-testid="button-boost-scheduled-post">{boostPost.isPending ? 'Preparing draft…' : 'Create boost draft'}</button>
                  <small className="ads-illustrative-note">Any reach estimate is illustrative only, not a platform forecast.</small>
                  {boostError && <p className="ads-alert ads-error" role="alert" data-testid="status-boost-error">{boostError}</p>}
                  {boostNotice && <p className="ads-alert ads-success" role="status" data-testid="status-boost-success"><Check size={14} />{boostNotice}</p>}
                  {boostPost.isError && <p className="ads-alert ads-error" role="alert">{errorText(boostPost.error, 'Scheduled post could not be prepared as a draft.')}</p>}
                </form>}
          </section>
          <section className="ads-panel ads-guardrail-panel">
            <span className="ads-guardrail-mark"><ShieldCheck size={17} /></span>
            <h3>Your budget stays yours</h3>
            <p>Campaigns saved here are drafts. There is no live ad account launch action in this workspace.</p>
          </section>
        </aside>
      </div>
      <CampaignAnalytics campaigns={campaignRows} onRetry={() => void campaigns.refetch()} loading={campaigns.isLoading} error={campaigns.isError} />
    </>}
  </main>;
}

export default PaidAdsDashboard;
