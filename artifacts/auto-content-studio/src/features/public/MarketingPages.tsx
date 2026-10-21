import { useState } from 'react';
import {
  ArrowDown, ArrowRight, ArrowUpRight, Check, CheckCircle2, ChevronRight,
  Clock3, Facebook, Instagram, Linkedin, LockKeyhole, Menu, MessageSquareText, Play,
  ShieldCheck, Sparkles, WandSparkles, X, Youtube,
} from 'lucide-react';
import './marketing-pages.css';

type LandingPageProps = {
  onStartFree: () => void;
  onSignIn: () => void;
};

type OnboardingPageProps = {
  step: number;
  businessName: string;
  setBusinessName: (value: string) => void;
  niche: string;
  setNiche: (value: string) => void;
  topic: string;
  setTopic: (value: string) => void;
  selectedPlatforms: string[];
  onTogglePlatform: (platform: string) => void;
  onConnect: (platform: string) => void;
  onSkipConnect: () => void;
  onSaveNiche: () => void;
  onGenerate: () => void;
  onSchedule: () => void;
  generated?: { caption: string; hashtags: string[]; bestTime: string } | null;
  busy?: boolean;
  error?: string | null;
  success?: string | null;
};

const supportedPlatforms = [
  { id: 'instagram', name: 'Instagram', Icon: Instagram, tint: 'rose' },
  { id: 'facebook', name: 'Facebook', Icon: Facebook, tint: 'blue' },
  { id: 'tiktok', name: 'TikTok', Icon: Play, tint: 'ink' },
  { id: 'linkedin', name: 'LinkedIn', Icon: Linkedin, tint: 'sky' },
  { id: 'x', name: 'X', mark: '𝕏', tint: 'ink' },
];

function Wordmark() {
  return <span className="acs-wordmark"><span className="acs-mark"><WandSparkles size={17} /></span><span>auto content<span className="acs-wordmark-light"> studio</span></span></span>;
}

export function LandingPage({ onStartFree, onSignIn }: LandingPageProps) {
  const [menuOpen, setMenuOpen] = useState(false);

  return (
    <main className="acs-public">
      <header className="acs-nav">
        <a className="acs-logo-link" href="#top" aria-label="Auto Content Studio home"><Wordmark /></a>
        <nav className={`acs-nav-links ${menuOpen ? 'is-open' : ''}`} aria-label="Main navigation">
          <a href="#how">How it works</a>
          <a href="#made-for">Made for your business</a>
          <a href="#control">Your call, always</a>
          <button className="acs-mobile-signin" type="button" onClick={onSignIn}>Sign in</button>
        </nav>
        <div className="acs-nav-actions">
          <button className="acs-link-button" type="button" onClick={onSignIn}>Sign in</button>
          <button className="acs-button acs-button-dark acs-nav-cta" type="button" onClick={onStartFree}>Get started <ArrowRight size={16} /></button>
        </div>
        <button className="acs-menu-toggle" type="button" aria-label={menuOpen ? 'Close navigation' : 'Open navigation'} aria-expanded={menuOpen} onClick={() => setMenuOpen(!menuOpen)}>
          {menuOpen ? <X size={21} /> : <Menu size={21} />}
        </button>
      </header>

      <section className="acs-hero" id="top">
        <div className="acs-hero-copy">
          <div className="acs-kicker"><span className="acs-kicker-line" />A steadier way to show up</div>
          <h1 className="acs-required-headline">Create, Schedule &amp; Grow on TikTok, Instagram, YouTube in 1 Click - Free</h1>
          <p className="acs-hero-description acs-required-subheadline">AI captions, auto-scheduling, analytics. No credit card needed.</p>
          <div className="acs-hero-actions">
            <button className="acs-button acs-button-dark acs-button-large" type="button" onClick={onStartFree}>Start Free <ArrowRight size={17} /></button>
            <a className="acs-text-cta" href="#how">See How It Works <ArrowDown size={15} /></a>
          </div>
          <div className="acs-value-note"><ShieldCheck size={17} /><span>You stay in control of every connected account and post.</span></div>
        </div>

        <div className="acs-hero-scene" role="img" aria-label="Illustrative social post draft for a local bakery">
          <div className="acs-scene-sun" />
        <div className="acs-scene-label"><span>THE DAILY PRACTICE</span><span>01 / 03</span></div>
          <div className="acs-scene-window">
            <div className="acs-post-top">
              <span className="acs-post-avatar">K</span>
              <span className="acs-post-account"><b>Kintu Kitchen</b><small>Draft for Instagram</small></span>
              <span className="acs-post-menu">···</span>
            </div>
            <div className="acs-food-art">
              <span className="acs-food-tag">FRESH THIS MORNING</span>
              <div className="acs-food-plate"><div className="acs-food-roll" /><div className="acs-food-roll second" /><span className="acs-food-leaf" /></div>
              <span className="acs-food-type">Made slowly.<br />Shared gladly.</span>
            </div>
            <div className="acs-post-bottom">
              <div className="acs-post-actions"><span className="acs-heart">♡</span><MessageSquareText size={16} /><span className="acs-save-mark">⌑</span></div>
              <p>Warm mandazi, straight from the pan. Stop by for a fresh batch today.</p>
              <span className="acs-hashtags">#KampalaEats&nbsp; #MadeFresh</span>
              <div className="acs-draft-status"><span><Check size={12} /></span> Your draft, ready to review</div>
            </div>
          </div>
          <div className="acs-float-note acs-float-ai"><span className="acs-float-icon"><Sparkles size={15} /></span><span><b>A good first draft</b><small>Shaped around your business</small></span></div>
          <div className="acs-float-note acs-float-control"><ShieldCheck size={17} /><span>Made for your approval</span></div>
          <div className="acs-scene-caption">Illustrative post preview</div>
        </div>
        <a href="#how" className="acs-scroll-hint" aria-label="Scroll to learn how it works"><span>SCROLL TO EXPLORE</span><ArrowDown size={15} /></a>
      </section>

      <section className="acs-marquee" aria-label="Connected social platforms">
        <span>Connect the channels you use</span>
        <div className="acs-platform-list">
          <span><Instagram size={16} /> Instagram</span><span><Facebook size={16} /> Facebook</span><span><Play size={15} /> TikTok</span><span><Linkedin size={16} /> LinkedIn</span><span className="acs-x-platform">𝕏 <b>X</b></span>
        </div>
        <span className="acs-youtube-note"><Youtube size={15} /> YouTube · Coming soon</span>
      </section>

      <section className="acs-how" id="how">
        <div className="acs-section-intro">
          <div className="acs-kicker"><span className="acs-kicker-line" />Small steps. Useful output.</div>
          <h2>A little structure<br />goes a <em>long way.</em></h2>
          <p>Connect an account, give us the idea, then review a ready-to-go post. Scheduling takes the busywork out; you keep the final say.</p>
        </div>
        <div className="acs-process">
          <article className="acs-process-item">
            <span className="acs-process-no">01</span><div className="acs-process-visual acs-visual-profile"><span className="acs-profile-stamp">YOUR<br />BUSINESS</span><span className="acs-profile-detail">Food · Kampala</span><span className="acs-profile-line" /></div>
            <div className="acs-process-copy"><span className="acs-micro">CONNECT YOUR ACCOUNT</span><h3>Bring your channels together</h3><p>Connect a supported social account securely. Choose which channel is right for each post.</p></div>
          </article>
          <article className="acs-process-item acs-process-middle">
            <span className="acs-process-no">02</span><div className="acs-process-visual acs-visual-caption"><span className="acs-caption-chip"><Sparkles size={13} /> FIRST DRAFT</span><p>Fresh from our kitchen to your table.<br />Come through for today’s special.</p><span className="acs-caption-hash">#KampalaFood #MadeWithCare</span></div>
            <div className="acs-process-copy"><span className="acs-micro">AI GENERATES YOUR POST</span><h3>Start with a useful draft</h3><p>AI turns your idea into a caption and hashtags. Add your own details and make the words yours.</p></div>
          </article>
          <article className="acs-process-item">
            <span className="acs-process-no">03</span><div className="acs-process-visual acs-visual-review"><div className="acs-review-top"><span>POST REVIEW</span><CheckCircle2 size={16} /></div><div className="acs-review-row"><span className="acs-review-dot" /> Instagram <small>Selected</small></div><div className="acs-review-row"><span className="acs-review-dot muted" /> Facebook <small>Optional</small></div><span className="acs-review-button">Review &amp; schedule <ArrowRight size={12} /></span></div>
            <div className="acs-process-copy"><span className="acs-micro">AUTO-SCHEDULE</span><h3>Choose when it goes out</h3><p>Set a time that works for you. Review the schedule and keep full control of what gets published.</p></div>
          </article>
        </div>
      </section>

      <section className="acs-features" aria-labelledby="acs-features-title">
        <div className="acs-features-heading"><div className="acs-kicker"><span className="acs-kicker-line" />A simple toolkit for showing up</div><h2 id="acs-features-title">Everything you need<br />to keep a <em>good rhythm.</em></h2></div>
        <div className="acs-feature-list">
          <article><span className="acs-feature-number">01</span><span className="acs-feature-symbol"><Sparkles size={19} /></span><div><h3>AI Captions</h3><p>Turn a product, moment, or rough idea into a caption you can make your own.</p></div><ArrowUpRight size={16} /></article>
          <article><span className="acs-feature-number">02</span><span className="acs-feature-symbol"><Clock3 size={19} /></span><div><h3>Scheduling Calendar</h3><p>Plan a post for a time that suits your business and see what’s coming up.</p></div><ArrowUpRight size={16} /></article>
          <article><span className="acs-feature-number">03</span><span className="acs-feature-symbol"><MessageSquareText size={19} /></span><div><h3>Analytics</h3><p>Keep an eye on post activity and learn which stories connect with your audience.</p></div><ArrowUpRight size={16} /></article>
          <article><span className="acs-feature-number">04</span><span className="acs-feature-symbol"><Play size={19} /></span><div><h3>Templates</h3><p>Get a starting structure for offers, introductions, product stories, and more.</p></div><ArrowUpRight size={16} /></article>
        </div>
      </section>

      <section className="acs-local" id="made-for">
        <div className="acs-local-image">
          <div className="acs-local-graphic"><span className="acs-local-sun" /><span className="acs-local-arch" /><span className="acs-local-pot" /><span className="acs-local-plant plant-one" /><span className="acs-local-plant plant-two" /><span className="acs-local-stool" /></div>
          <div className="acs-local-photo-note">A GOOD DAY TO BUILD SOMETHING</div>
        </div>
        <div className="acs-local-copy">
          <div className="acs-kicker"><span className="acs-kicker-line" />Made for the work behind the work</div>
          <h2>For the shop<br />that’s <em>already busy.</em></h2>
          <p>Running a business takes enough of your day. Auto Content Studio is for the person opening the shop, packing the orders, welcoming customers, and still trying to keep the page alive.</p>
          <div className="acs-local-points">
            <div><span className="acs-point-icon"><Clock3 size={17} /></span><span><b>Fit it into the day you have</b><small>Build a post in the gaps, not around a complicated workflow.</small></span></div>
            <div><span className="acs-point-icon"><MessageSquareText size={17} /></span><span><b>Start from real details</b><small>Today’s menu, a new service, the reason you started.</small></span></div>
            <div><span className="acs-point-icon"><LockKeyhole size={17} /></span><span><b>Keep your hands on the wheel</b><small>Choose where and when your content goes out.</small></span></div>
          </div>
          <button className="acs-button acs-button-dark" type="button" onClick={onStartFree}>Build your first post <ArrowRight size={16} /></button>
        </div>
      </section>

      <section className="acs-control" id="control">
        <div className="acs-control-copy">
          <div className="acs-kicker"><span className="acs-kicker-line" />Helpful, not hands-off</div>
          <h2>AI can help write it.<br /><em>You decide what’s right.</em></h2>
          <p>Use the draft as-is, change a line, or start over. Choose your platforms. Schedule when you’re ready. Your account connections and publishing choices stay in your control.</p>
          <div className="acs-control-list"><span><Check size={14} /> Review each caption</span><span><Check size={14} /> Select your destinations</span><span><Check size={14} /> Approve before anything goes live</span></div>
        </div>
        <div className="acs-control-art">
          <div className="acs-control-orbit orbit-a" /><div className="acs-control-orbit orbit-b" />
          <div className="acs-control-card">
            <div className="acs-control-card-head"><span>YOUR POST</span><span className="acs-control-draft">DRAFT</span></div>
            <h3>Tell the story your way.</h3>
            <p>Every order is made with care. Thank you for letting us be part of your table.</p>
            <div className="acs-control-card-bottom"><span>Instagram</span><span>Not scheduled</span></div>
          </div>
          <span className="acs-control-sticker"><ShieldCheck size={19} /> You’re in control</span>
        </div>
      </section>

      <section className="acs-pricing" id="pricing" aria-labelledby="acs-pricing-title">
        <div className="acs-pricing-intro"><div className="acs-kicker"><span className="acs-kicker-line" />A clear place to start</div><h2 id="acs-pricing-title">Room to begin.<br /><em>Space to grow.</em></h2><p>Try the essentials for free. Choose Pro when you’re ready for more.</p></div>
        <div className="acs-plan-grid">
          <article className="acs-plan-card">
            <span className="acs-plan-label">A GOOD START</span><h3>Free</h3><p className="acs-plan-price">$0 <small>/ month</small></p><p className="acs-plan-description">Build a consistent posting habit with the essentials.</p>
            <ul><li><Check size={14} /> 3 social accounts</li><li><Check size={14} /> 10 scheduled posts / month</li><li><Check size={14} /> AI caption drafts</li><li><Check size={14} /> Review before publishing</li></ul>
            <button className="acs-button acs-button-dark" type="button" onClick={onStartFree}>Start Free <ArrowRight size={15} /></button>
          </article>
          <article className="acs-plan-card acs-plan-pro">
            <span className="acs-plan-label">WHEN YOU’RE READY</span><h3>Pro <span className="acs-coming-pill">COMING SOON</span></h3><p className="acs-plan-price">$9 <small>/ month</small></p><p className="acs-plan-description">More room for the ideas and channels you manage.</p>
            <ul><li><Check size={14} /> Unlimited social accounts</li><li><Check size={14} /> Unlimited scheduled posts</li><li><Check size={14} /> AI caption drafts</li><li><Check size={14} /> Analytics and planning tools</li></ul>
            <button className="acs-button acs-button-disabled" type="button" disabled aria-disabled="true">Coming Soon</button>
          </article>
        </div>
        <p className="acs-plan-footnote">No credit card needed to start with Free.</p>
      </section>

      <section className="acs-examples" aria-labelledby="acs-examples-title">
        <div className="acs-examples-heading"><div className="acs-kicker"><span className="acs-kicker-line" />A few ways to begin</div><h2 id="acs-examples-title">Your work has<br /><em>stories to share.</em></h2><p>Illustrative examples, not customer reviews. Start with the details your customers already ask about.</p></div>
        <div className="acs-example-grid">
          <article><span className="acs-example-index">01 · RETAIL</span><h3>Show a new arrival</h3><p>Introduce one product, share its real details, and invite customers to ask a question.</p></article>
          <article><span className="acs-example-index">02 · FOOD &amp; DRINK</span><h3>Share what’s fresh</h3><p>Turn a daily menu, new batch, or behind-the-scenes moment into a post draft.</p></article>
          <article><span className="acs-example-index">03 · SERVICES</span><h3>Explain how it works</h3><p>Answer a common customer question and make the next step clear.</p></article>
        </div>
      </section>

      <section className="acs-closing">
        <div className="acs-closing-inner"><div className="acs-closing-index">A FRESH START, WHEN YOU’RE READY</div><h2>Make room for<br /><em>showing up.</em></h2><p>Start with one idea. Your next post can grow from there.</p><button className="acs-button acs-button-cream" type="button" onClick={onStartFree}>Start Free <ArrowRight size={16} /></button><span className="acs-closing-mark"><WandSparkles size={104} strokeWidth={0.75} /></span></div>
      </section>

      <footer className="acs-footer"><a className="acs-logo-link" href="#top"><Wordmark /></a><span>Thoughtful tools for the people building something of their own.</span><nav className="acs-footer-links" aria-label="Legal and company links"><a href="/privacy">Privacy</a><a href="/terms">Terms</a><a href="/pricing">Pricing</a><a href="/blog">Blog</a></nav><button className="acs-link-button" type="button" onClick={onSignIn}>Already have an account? Sign in <ArrowUpRight size={14} /></button></footer>
    </main>
  );
}

function PlatformMark({ platform }: { platform: string }) {
  const found = supportedPlatforms.find((item) => item.id === platform);
  if (!found) return null;
  if (found.mark) return <span className={`acs-platform-mark ${found.tint}`}>{found.mark}</span>;
  const Icon = found.Icon;
  return Icon ? <span className={`acs-platform-mark ${found.tint}`}><Icon size={19} /></span> : null;
}

export function OnboardingPage({
  step, businessName, setBusinessName, niche, setNiche, topic, setTopic, selectedPlatforms,
  onTogglePlatform, onConnect, onSkipConnect, onSaveNiche, onGenerate, onSchedule, generated,
  busy = false, error, success,
}: OnboardingPageProps) {
  const [showAllNiches, setShowAllNiches] = useState(false);
  const stepNumber = Math.max(1, Math.min(4, step));
  const stepLabel = stepNumber === 1 ? 'Your business' : stepNumber === 2 ? 'Connect channels' : stepNumber === 3 ? 'Your first idea' : 'Review your draft';
  const nicheChoices = ['Food & drink', 'Beauty & wellness', 'Retail & products', 'Professional services', 'Creative business', 'Other'];

  return (
    <main className="acs-onboard">
      <header className="acs-onboard-nav"><Wordmark /><span className="acs-onboard-security"><LockKeyhole size={14} /> Your workspace is private</span></header>
      <div className="acs-onboard-layout">
        <aside className="acs-onboard-aside">
          <div className="acs-onboard-aside-top"><span className="acs-onboard-kicker">A GOOD PLACE TO BEGIN</span><h1>Let’s get to know<br />your <em>business.</em></h1><p>A few details help us make your first draft feel closer to home. You can change them any time.</p></div>
          <div className="acs-onboard-side-note"><span className="acs-side-note-icon"><ShieldCheck size={18} /></span><span><b>Your business, your decisions.</b><small>We’ll never publish without your approval.</small></span></div>
          <div className="acs-onboard-side-decoration"><div className="acs-side-sun" /><div className="acs-side-arch" /><div className="acs-side-stem stem-one" /><div className="acs-side-stem stem-two" /><span className="acs-side-studio">AUTO CONTENT STUDIO · KAMPALA</span></div>
        </aside>
        <section className="acs-onboard-main" aria-label={`Onboarding step ${stepNumber} of 4: ${stepLabel}`}>
          <div className="acs-onboard-progress-head"><span><b>STEP 0{stepNumber}</b> / 04</span><span>{stepLabel}</span></div>
          <div className="acs-onboard-progress"><span style={{ width: `${stepNumber * 25}%` }} /></div>

          {stepNumber === 1 && <div className="acs-onboard-form">
            <div className="acs-form-heading"><span className="acs-form-eyebrow">FIRST, THE BASICS</span><h2>What should we call<br />your business?</h2><p>We’ll use this to make your content feel like it belongs to you.</p></div>
            <label className="acs-field-label" htmlFor="acs-business-name">Business name</label>
            <input id="acs-business-name" className="acs-input" value={businessName} onChange={(event) => setBusinessName(event.target.value)} placeholder="For example, Kintu Kitchen" autoComplete="organization" />
            <label className="acs-field-label acs-niche-label">Which best describes your work?</label>
            <div className="acs-niche-grid">
              {(showAllNiches ? [...nicheChoices, 'Education & learning', 'Travel & hospitality', 'Community & culture'] : nicheChoices).map((choice) => <button type="button" key={choice} className={`acs-niche-choice ${niche === choice ? 'selected' : ''}`} onClick={() => setNiche(choice)} aria-pressed={niche === choice}>{choice}{niche === choice && <Check size={14} />}</button>)}
            </div>
            <button type="button" className="acs-more-niches" onClick={() => setShowAllNiches(!showAllNiches)}>{showAllNiches ? 'Show fewer options' : 'Show more options'} <ChevronRight size={14} className={showAllNiches ? 'rotated' : ''} /></button>
            <div className="acs-onboard-actions"><span className="acs-step-aside">You can add more details later.</span><button className="acs-button acs-button-dark" type="button" onClick={onSaveNiche} disabled={!businessName.trim() || !niche || busy}>{busy ? 'Saving your details…' : 'Continue'} <ArrowRight size={16} /></button></div>
          </div>}

          {stepNumber === 2 && <div className="acs-onboard-form">
            <div className="acs-form-heading"><span className="acs-form-eyebrow">YOUR CHANNELS, YOUR CHOICE</span><h2>Where do you<br />show up?</h2><p>Select the channels you’d like to work with. Connect now, or skip and come back later.</p></div>
            <div className="acs-connect-list">
              {supportedPlatforms.map(({ id, name }) => <article key={id} className={`acs-connect-row ${selectedPlatforms.includes(id) ? 'is-selected' : ''}`}><button className="acs-connect-select" type="button" aria-pressed={selectedPlatforms.includes(id)} aria-label={`Select ${name}`} onClick={() => onTogglePlatform(id)}><PlatformMark platform={id} /><span className="acs-connect-name">{name}</span>{selectedPlatforms.includes(id) && <span className="acs-selected-indicator"><Check size={13} /></span>}</button><button type="button" className="acs-connect-action" onClick={() => onConnect(id)}>Connect <ArrowUpRight size={14} /></button></article>)}
              <article className="acs-connect-row acs-connect-unavailable"><span className="acs-connect-select"><span className="acs-platform-mark youtube"><Youtube size={19} /></span><span className="acs-connect-name">YouTube</span></span><span className="acs-coming-soon">Coming soon</span></article>
            </div>
            <p className="acs-connect-footnote"><LockKeyhole size={13} /> Connecting opens the platform’s secure authorization. Auto Content Studio never sees your password.</p>
            <div className="acs-onboard-actions"><button className="acs-button acs-button-quiet" type="button" onClick={onSkipConnect}>I’ll do this later</button><button className="acs-button acs-button-dark" type="button" onClick={onSkipConnect}>Continue <ArrowRight size={16} /></button></div>
          </div>}

          {stepNumber === 3 && <div className="acs-onboard-form">
            <div className="acs-form-heading"><span className="acs-form-eyebrow">ONE SMALL IDEA</span><h2>What’s happening<br />in your business?</h2><p>Pick one thing you’d like to tell people. A product, a service, a new opening time, or a story behind the work.</p></div>
            <label className="acs-field-label" htmlFor="acs-topic">Your post idea</label>
            <textarea id="acs-topic" className="acs-input acs-textarea" value={topic} onChange={(event) => setTopic(event.target.value)} placeholder="We’re making a fresh batch of passion fruit juice today…" rows={4} />
            <div className="acs-topic-suggestions"><span>NEED A STARTING POINT?</span>{['A new product or service', 'A behind-the-scenes moment', 'A useful tip for customers'].map((suggestion) => <button key={suggestion} type="button" onClick={() => setTopic(suggestion)}>{suggestion} <ArrowUpRight size={12} /></button>)}</div>
            <div className="acs-onboard-actions"><span className="acs-step-aside">A rough idea is enough.</span><button className="acs-button acs-button-dark" type="button" onClick={onGenerate} disabled={!topic.trim() || busy}>{busy ? <><span className="acs-button-pulse" /> Finding the words…</> : <>Create a first draft <Sparkles size={15} /></>}</button></div>
          </div>}

          {stepNumber === 4 && <div className="acs-onboard-form acs-review-form">
            <div className="acs-form-heading"><span className="acs-form-eyebrow">A PLACE TO START</span><h2>Your first draft<br />is <em>ready to shape.</em></h2><p>Read it through and make it sound more like you. This is your draft, not a final decision.</p></div>
            {generated ? <div className="acs-generated-card">
              <div className="acs-generated-top"><span><Sparkles size={14} /> DRAFT FOR {businessName || 'YOUR BUSINESS'}</span><span>EDITABLE</span></div>
              <p className="acs-generated-caption">{generated.caption}</p>
              {generated.hashtags.length > 0 && <div className="acs-generated-tags">{generated.hashtags.map((tag) => <span key={tag}>{tag.startsWith('#') ? tag : `#${tag}`}</span>)}</div>}
              <div className="acs-generated-time"><Clock3 size={14} /><span>Suggested time</span><b>{generated.bestTime}</b></div>
            </div> : <div className="acs-empty-draft"><div className="acs-empty-icon"><WandSparkles size={21} /></div><b>Your draft will appear here</b><span>Go back and share a post idea to get started.</span></div>}
            {generated && <div className="acs-review-control"><span><ShieldCheck size={16} /> Nothing is published until you choose to schedule it.</span><button type="button" onClick={onGenerate} disabled={busy}>{busy ? 'Refreshing…' : 'Try another draft'}</button></div>}
            <div className="acs-onboard-actions acs-review-actions"><span className="acs-step-aside">You’re in control of when this goes out.</span><button className="acs-button acs-button-dark" type="button" onClick={onSchedule} disabled={!generated || busy}>{busy ? 'Saving…' : 'Schedule this post'} <ArrowRight size={16} /></button></div>
          </div>}

          {error && <div className="acs-feedback acs-feedback-error" role="alert">{error}</div>}
          {success && <div className="acs-feedback acs-feedback-success" role="status"><CheckCircle2 size={16} />{success}</div>}
          <footer className="acs-onboard-footer"><span>Auto Content Studio</span><span>Built around your business, not the other way around.</span></footer>
        </section>
      </div>
    </main>
  );
}
