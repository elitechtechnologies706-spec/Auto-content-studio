import { useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowRight, CalendarDays, Megaphone, Plus, Sparkles } from "lucide-react";
import { Link } from "wouter";
import {
  CampaignCreateInputObjective,
  getListCampaignsQueryKey,
  useCreateCampaign,
  useListCampaigns,
} from "@workspace/api-client-react";
import type { CampaignCreateInput } from "@workspace/api-client-react";
import "./campaigns.css";

const cookieRequest = { credentials: "include" as RequestCredentials };

function kampalaDate(value: string | null) {
  if (!value) return "Not set";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "Not set";
  return new Intl.DateTimeFormat("en-UG", {
    timeZone: "Africa/Kampala",
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

function displayObjective(objective: string) {
  if (objective === CampaignCreateInputObjective.TREND_ONLINE) return "Trend Online";
  if (objective === CampaignCreateInputObjective.GET_SALES) return "Get Sales";
  return "WhatsApp Leads";
}

export function CampaignsPage() {
  const queryClient = useQueryClient();
  const campaigns = useListCampaigns({
    query: { queryKey: getListCampaignsQueryKey() },
    request: cookieRequest,
  });
  const createCampaign = useCreateCampaign({ request: cookieRequest });
  const [name, setName] = useState("");
  const [objective, setObjective] = useState<CampaignCreateInput["objective"]>(
    CampaignCreateInputObjective.GET_SALES,
  );
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const cleanName = name.trim();
    if (cleanName.length < 2) {
      setError("Enter a campaign name with at least two characters.");
      return;
    }
    setError("");
    setMessage("");
    createCampaign.mutate(
      { data: { name: cleanName, objective } },
      {
        onSuccess: () => {
          setName("");
          setMessage("Your seven-day campaign is active.");
          void queryClient.invalidateQueries({ queryKey: getListCampaignsQueryKey() });
        },
        onError: (mutationError) => {
          setError(mutationError.message || "The campaign could not be saved. Please try again.");
        },
      },
    );
  };

  return (
    <div className="p2-page campaigns-page">
      <div className="p2-heading">
        <div>
          <span className="p2-kicker">Campaigns</span>
          <h1>Plan a week of content</h1>
          <p>Choose whether the campaign should build local reach or drive real enquiries.</p>
        </div>
        <Link className="p2-button secondary campaigns-calendar-link" href="/calendar">
          <CalendarDays size={14} /> View calendar <ArrowRight size={13} />
        </Link>
      </div>

      <div className="campaigns-layout">
        <section className="campaigns-panel">
          <div className="campaigns-panel-heading">
            <span className="campaigns-icon"><Plus size={16} /></span>
            <div>
              <h2>Start a campaign</h2>
              <p>It runs for seven days and stays in your workspace.</p>
            </div>
          </div>
          <form className="campaigns-form" onSubmit={submit}>
            <label>
              <span>Campaign name</span>
              <input
                value={name}
                onChange={(event) => setName(event.target.value)}
                maxLength={100}
                minLength={2}
                placeholder="e.g. Kampala lunch week"
                required
              />
            </label>
            <fieldset className="campaigns-objectives">
              <legend>What should this campaign do?</legend>
              <label className={objective === CampaignCreateInputObjective.TREND_ONLINE ? "selected" : ""}>
                <input
                  type="radio"
                  name="campaign-objective"
                  value={CampaignCreateInputObjective.TREND_ONLINE}
                  checked={objective === CampaignCreateInputObjective.TREND_ONLINE}
                  onChange={() => setObjective(CampaignCreateInputObjective.TREND_ONLINE)}
                />
                <span className="campaigns-objective-icon"><Sparkles size={15} /></span>
                <span><strong>Trend Online</strong><small>Build discovery with timely topics and relevant local hashtags.</small></span>
              </label>
              <label className={objective === CampaignCreateInputObjective.GET_SALES ? "selected" : ""}>
                <input
                  type="radio"
                  name="campaign-objective"
                  value={CampaignCreateInputObjective.GET_SALES}
                  checked={objective === CampaignCreateInputObjective.GET_SALES}
                  onChange={() => setObjective(CampaignCreateInputObjective.GET_SALES)}
                />
                <span className="campaigns-objective-icon sales"><Megaphone size={15} /></span>
                <span><strong>Get Sales</strong><small>Encourage an order or WhatsApp enquiry using verified business details.</small></span>
              </label>
            </fieldset>
            {error && <p className="campaigns-feedback error" role="alert">{error}</p>}
            {message && <p className="campaigns-feedback success" role="status">{message}</p>}
            <button className="p2-button primary campaigns-submit" disabled={createCampaign.isPending} type="submit">
              {createCampaign.isPending ? "Starting campaign…" : "Start seven-day campaign"}
              {!createCampaign.isPending && <ArrowRight size={14} />}
            </button>
          </form>
        </section>

        <section className="campaigns-panel campaigns-list-panel">
          <div className="campaigns-panel-heading">
            <span className="campaigns-icon list"><CalendarDays size={16} /></span>
            <div>
              <h2>Your campaigns</h2>
              <p>Campaigns created in this account.</p>
            </div>
          </div>
          {campaigns.isLoading ? (
            <div className="campaigns-state" role="status">Loading campaigns…</div>
          ) : campaigns.isError ? (
            <div className="campaigns-state error" role="alert">Campaigns could not be loaded. Refresh and try again.</div>
          ) : campaigns.data?.length ? (
            <div className="campaigns-list">
              {campaigns.data.map((campaign) => (
                <article className="campaigns-item" key={campaign.id}>
                  <div className="campaigns-item-title">
                    <div><h3>{campaign.name}</h3><span>{displayObjective(campaign.objective)}</span></div>
                    <span className={`campaigns-status ${campaign.status.toLowerCase()}`}>{campaign.status.replaceAll("_", " ")}</span>
                  </div>
                  <p>Starts {kampalaDate(campaign.startsAt)} · Ends {kampalaDate(campaign.endsAt)}</p>
                  <div className="campaigns-item-actions">
                    <Link className="p2-button subtle" href="/calendar"><CalendarDays size={13} /> Open calendar</Link>
                    <Link className="p2-button secondary" href="/create"><Plus size={13} /> Create a post</Link>
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <div className="campaigns-empty">
              <span><Megaphone size={19} /></span>
              <strong>No campaigns yet</strong>
              <p>Create a seven-day campaign to organize reach or sales content.</p>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
