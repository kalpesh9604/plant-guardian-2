import { Suspense, useState } from "react";
import {
  ArrowDownRight,
  ArrowRight,
  Bell,
  Brain,
  Check,
  CircleAlert,
  Clock3,
  Droplets,
  Leaf,
  Plus,
  Sparkles,
  Sprout
} from "lucide-react";
import { apiRequest } from "../services/api";
import { formatDateTime } from "../services/formatDate";
import "./Dashboard.css";

function Dashboard({
  user,
  plants,
  stats,
  loading,
  activities,
  memoryInsights,
  reminders,
  dateFormat,
  WateringChart,
  onAddPlant,
  onNavigate,
  onSelectPlant,
  onRefresh
}) {
  const [completingReminder, setCompletingReminder] = useState(null);
  const [actionError, setActionError] = useState("");
  const [currentDate] = useState(() => new Date());

  const healthEntries = stats.plantHealth || [];
  const healthScore = healthEntries.length
    ? Math.round(healthEntries.reduce((total, plant) => total + plant.healthScore, 0) / healthEntries.length)
    : null;
  const attentionCount = healthEntries.filter(plant => plant.healthScore < 75).length;
  const openReminders = reminders.filter(reminder => reminder.status === "pending");
  const overdueCount = openReminders.filter(reminder => Boolean(reminder.is_overdue)).length;
  const recommendations = healthEntries.flatMap(plant =>
    (plant.recommendations || [])
      .filter(recommendation => recommendation.priority === "high" || recommendation.priority === "medium")
      .map(recommendation => ({
      ...recommendation,
      plantName: plant.name,
      plantId: plant.id
      }))
  ).slice(0, 3);
  const firstName = user.name?.trim().split(/\s+/)[0] || "there";
  const hour = currentDate.getHours();
  const metricValue = value => loading ? "—" : value;
  const greeting = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  const today = currentDate.toLocaleDateString(undefined, {
    weekday: "long",
    month: "long",
    day: "numeric"
  });

  async function completeReminder(reminderId) {
    setCompletingReminder(reminderId);
    setActionError("");
    try {
      await apiRequest(`/reminders/${reminderId}/complete`, { method: "PATCH" });
      await onRefresh();
    } catch (error) {
      setActionError(error.message);
    } finally {
      setCompletingReminder(null);
    }
  }

  return (
    <div className="command-dashboard">
      <section className="dashboard-hero">
        <div className="hero-copy">
          <span className="hero-kicker"><Sparkles size={14} /> YOUR GARDEN, IN FOCUS</span>
          <p className="hero-date">{today}</p>
          <h2>{greeting}, {firstName}.</h2>
          <p className="hero-description">
            A clear view of your plants, care routines, and the next useful step.
          </p>
          <div className="hero-actions">
            <button type="button" className="hero-primary" onClick={onAddPlant}>
              <Plus size={17} /> Add a plant
            </button>
            <button type="button" className="hero-secondary" onClick={() => onNavigate("Reminders")}>
              View care schedule <ArrowRight size={16} />
            </button>
          </div>
        </div>
        <div className="hero-orbit" aria-hidden="true">
          <div className="orbit-ring orbit-ring-one" />
          <div className="orbit-ring orbit-ring-two" />
          <div className="orbit-glow" />
          <div className="orbit-plant"><Sprout size={48} strokeWidth={1.35} /></div>
          <span className="orbit-chip orbit-chip-blue"><Droplets size={14} /></span>
          <span className="orbit-chip orbit-chip-lilac"><Leaf size={14} /></span>
        </div>
        <div className="hero-footnote">
          <span className="hero-status-dot" />
          Based on your saved plant and care records
        </div>
      </section>

      <section className="dashboard-metrics" aria-label="Garden summary">
        <article className="metric-card metric-blue">
          <div className="metric-icon"><Sprout size={19} /></div>
          <p>Plant collection</p>
          <strong>{metricValue(stats.totalPlants)}</strong>
          <span>{stats.totalPlants === 1 ? "plant in your garden" : "plants in your garden"}</span>
        </article>
        <article className="metric-card metric-lilac">
          <div className="metric-icon"><Brain size={19} /></div>
          <p>Garden health</p>
          <strong>{loading || healthScore === null ? "—" : `${healthScore}%`}</strong>
          <span>{healthScore === null ? "Add plants to see assessments" : `${attentionCount} plant${attentionCount === 1 ? "" : "s"} need${attentionCount === 1 ? "s" : ""} a closer look`}</span>
        </article>
        <article className="metric-card metric-amber">
          <div className="metric-icon"><Bell size={19} /></div>
          <p>Open care tasks</p>
          <strong>{metricValue(stats.pendingReminders)}</strong>
          <span>{overdueCount ? `${overdueCount} overdue` : "Nothing overdue"}</span>
        </article>
        <article className="metric-card metric-coral">
          <div className="metric-icon"><Droplets size={19} /></div>
          <p>Watering records</p>
          <strong>{metricValue(stats.totalWaterings)}</strong>
          <span>Recorded in your care history</span>
        </article>
      </section>

      <div className="dashboard-main-grid">
        <section className="dashboard-card watering-card">
          <div className="dashboard-card-heading">
            <div>
              <span className="section-eyebrow">CARE ACTIVITY</span>
              <h3>Watering rhythm</h3>
              <p>Recorded watering events over the last 7 days</p>
            </div>
            <span className="card-icon card-icon-blue"><Droplets size={18} /></span>
          </div>
          {stats.wateringHistory?.length ? (
            <div className="dashboard-chart">
              <Suspense fallback={<p className="recent-empty">Loading watering chart...</p>}>
                <WateringChart data={stats.wateringHistory} />
              </Suspense>
            </div>
          ) : (
            <div className="dashboard-empty-chart">
              <div className="empty-chart-icon"><Droplets size={20} /></div>
              <strong>{loading ? "Loading watering history..." : "No watering records yet"}</strong>
              {!loading && (
                <>
                  <span>Log a watering activity to see your garden's rhythm here.</span>
                  <button type="button" className="inline-action" onClick={() => onNavigate("My Plants")}>
                    Record plant care <ArrowRight size={15} />
                  </button>
                </>
              )}
            </div>
          )}
        </section>

        <section className="dashboard-card intelligence-card">
          <div className="dashboard-card-heading">
            <div>
              <span className="section-eyebrow">DAILY BOTANICAL BRIEFING</span>
              <h3>What needs your attention</h3>
            </div>
            <span className="card-icon card-icon-lilac"><Brain size={18} /></span>
          </div>
          <div className="intelligence-basis"><span /> RULE-BASED · SAVED DATA</div>
          {recommendations.length ? (
            <div className="recommendation-list">
              {recommendations.map((item, index) => (
                <button
                  type="button"
                  className="recommendation-item"
                  key={`${item.plantId}-${item.category}-${index}`}
                  onClick={() => onSelectPlant(item.plantId)}
                >
                  <span className={`recommendation-marker ${index === 0 ? "marker-amber" : "marker-lilac"}`}>
                    {index === 0 ? <CircleAlert size={16} /> : <Leaf size={16} />}
                  </span>
                  <span className="recommendation-copy">
                    <strong>{item.category}</strong>
                    <small>{item.plantName} · {item.message}</small>
                  </span>
                  <ArrowRight size={16} />
                </button>
              ))}
            </div>
          ) : (
            <div className="intelligence-empty">
              <span className="intelligence-check"><Check size={18} /></span>
              <strong>{loading ? "Loading your garden insights..." : plants.length ? "No care flags from recorded data" : "Your garden insights start here"}</strong>
              {!loading && (
                <p>
                  {plants.length
                    ? "There are no rule-based recommendations right now. Keep plant details and care records up to date."
                    : "Add a plant and its care details to receive guidance based on your records."}
                </p>
              )}
            </div>
          )}
          <p className="data-disclaimer">
            Guidance is an estimate based on saved details, not a sensor reading or confirmed diagnosis.
          </p>
          <p className="data-disclaimer">{openReminders.length} open care task{openReminders.length === 1 ? "" : "s"} · {overdueCount} overdue</p>
          <button type="button" className="quiet-link" onClick={() => onNavigate("AI Assistant")}>
            Open botanical assistant <ArrowRight size={15} />
          </button>
        </section>
      </div>

      <section className="dashboard-card memory-dashboard-card">
        <div className="dashboard-card-heading">
          <div>
            <span className="section-eyebrow">PLANT MEMORY ENGINE</span>
            <h3>History-backed insights</h3>
            <p>Patterns are shown only when supported by saved plant records.</p>
          </div>
          <span className="card-icon card-icon-lilac"><Leaf size={18} /></span>
        </div>
        {loading && !memoryInsights.length ? (
          <p className="recent-empty">Loading recorded memory insights...</p>
        ) : memoryInsights.length ? (
          <div className="memory-dashboard-list">
            {memoryInsights.slice(0, 5).map(insight => (
              <button
                type="button"
                key={`${insight.plantId}-${insight.id}`}
                className="memory-dashboard-item"
                onClick={() => onSelectPlant(insight.plantId)}
              >
                <span className="memory-dashboard-marker"><Leaf size={15} /></span>
                <span className="memory-dashboard-copy">
                  <strong>{insight.title} · {insight.plantName}</strong>
                  <small>{insight.message}</small>
                  <small>
                    {insight.evidence.length
                      ? `Evidence: ${insight.evidence.map(item => item.summary).join(" · ")}`
                      : "Based on the absence of a user-reported observation in the past 30 days."}
                  </small>
                </span>
                <ArrowRight size={15} />
              </button>
            ))}
          </div>
        ) : (
          <div className="intelligence-empty memory-dashboard-empty">
            <span className="intelligence-check"><Check size={18} /></span>
            <strong>{plants.length ? "No history-backed insights yet" : "Plant memory starts with your first plant"}</strong>
            <p>
              {plants.length
                ? "More observations, assessments, and treatment outcomes are needed before a pattern can be supported."
                : "Saved observations and care history can reveal patterns over time."}
            </p>
          </div>
        )}
      </section>

      <div className="dashboard-lower-grid">
        <section className="dashboard-card plants-card">
          <div className="dashboard-card-heading">
            <div>
              <span className="section-eyebrow">YOUR COLLECTION</span>
              <h3>Plants at a glance</h3>
              <p>Profiles and rule-based health assessments</p>
            </div>
            <button type="button" className="quiet-link" onClick={() => onNavigate("My Plants")}>
              View collection <ArrowRight size={15} />
            </button>
          </div>
          {loading && !plants.length ? (
            <p className="recent-empty">Loading your plant collection...</p>
          ) : plants.length ? (
            <div className="plant-overview-list">
              {plants.slice(0, 4).map(plant => {
                const assessment = healthEntries.find(item => item.id === plant.id);
                const score = assessment?.healthScore;
                return (
                  <button
                    type="button"
                    className="plant-overview-row"
                    key={plant.id}
                    onClick={() => onSelectPlant(plant.id)}
                  >
                    <span className="plant-mark"><Leaf size={19} /></span>
                    <span className="plant-overview-name">
                      <strong>{plant.name}</strong>
                      <small>{plant.species || plant.location || "Plant profile"}</small>
                    </span>
                    <span className="plant-health-meter">
                      <span className="health-meter-label">{score === undefined ? "Not assessed" : `${score}/100`}</span>
                      <span className="health-meter-track">
                        <span style={{ width: `${Math.min(100, Math.max(0, score || 0))}%` }} />
                      </span>
                    </span>
                    <ArrowRight size={16} className="plant-row-arrow" />
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="collection-empty">
              <span className="collection-empty-icon"><Sprout size={22} /></span>
              <strong>Your collection is ready to grow</strong>
              <p>Add your first plant to keep its care details and history together.</p>
              <button type="button" className="inline-action" onClick={onAddPlant}>
                Add your first plant <ArrowRight size={15} />
              </button>
            </div>
          )}
        </section>

        <section className="dashboard-card schedule-card">
          <div className="dashboard-card-heading">
            <div>
              <span className="section-eyebrow">UP NEXT</span>
              <h3>Care schedule</h3>
              <p>Your saved reminders</p>
            </div>
            <button type="button" className="quiet-link" onClick={() => onNavigate("Reminders")}>
              All reminders <ArrowRight size={15} />
            </button>
          </div>
          {actionError && <p className="dashboard-action-error" role="alert">{actionError}</p>}
          {loading && !openReminders.length ? (
            <p className="recent-empty">Loading your care schedule...</p>
          ) : openReminders.length ? (
            <div className="schedule-list">
              {openReminders.slice(0, 4).map(reminder => (
                <div className="schedule-row" key={reminder.id}>
                  <span className={`schedule-icon ${reminder.is_overdue ? "schedule-overdue" : ""}`}>
                    {reminder.is_overdue ? <CircleAlert size={16} /> : <Clock3 size={16} />}
                  </span>
                  <span className="schedule-copy">
                    <strong>{reminder.reminder_type} · {reminder.plant_name}</strong>
                    <small className={reminder.is_overdue ? "overdue-label" : ""}>
                      {reminder.is_overdue ? "Overdue · " : ""}{formatDateTime(reminder.due_at, dateFormat)}
                    </small>
                  </span>
                  <button
                    type="button"
                    className="complete-reminder"
                    aria-label={`Mark ${reminder.reminder_type} reminder for ${reminder.plant_name} complete`}
                    disabled={completingReminder === reminder.id}
                    onClick={() => completeReminder(reminder.id)}
                  >
                    <Check size={15} />
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <div className="schedule-empty">
              <span className="schedule-empty-icon"><Check size={19} /></span>
              <strong>No open care tasks</strong>
              <p>Your saved reminders will appear here.</p>
              {plants.length > 0 && (
                <button type="button" className="inline-action" onClick={() => onNavigate("Reminders")}>
                  Schedule care <ArrowRight size={15} />
                </button>
              )}
            </div>
          )}
        </section>
      </div>

      <section className="dashboard-card recent-card">
        <div className="dashboard-card-heading">
          <div>
            <span className="section-eyebrow">RECENTLY RECORDED</span>
            <h3>Care activity</h3>
          </div>
          <button type="button" className="quiet-link" onClick={() => onNavigate("Monitoring")}>
            Care history <ArrowRight size={15} />
          </button>
        </div>
        {loading && !activities.length ? (
          <p className="recent-empty">Loading recent care activity...</p>
        ) : activities.length ? (
          <div className="recent-activity-list">
            {activities.slice(0, 5).map(activity => (
              <div className="recent-activity-row" key={activity.id}>
                <span className="recent-activity-icon"><ArrowDownRight size={16} /></span>
                <span className="recent-activity-copy">
                  <strong>{activity.action_type} · {activity.plant_name}</strong>
                  <small>{activity.observation || activity.notes || "Care activity recorded"}</small>
                </span>
                <time>{formatDateTime(activity.created_at, dateFormat)}</time>
              </div>
            ))}
          </div>
        ) : (
          <p className="recent-empty">Your saved care activities will appear here.</p>
        )}
      </section>
    </div>
  );
}

export default Dashboard;
