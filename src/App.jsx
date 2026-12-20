import Auth from "./components/Auth";
import { apiRequest } from "./services/api";
import { formatDate } from "./services/formatDate";
import { lazy, useCallback, useEffect, useRef, useState } from "react";
import { Capacitor } from "@capacitor/core";
import { App as CapacitorApp } from "@capacitor/app";
import { Camera, CameraResultType, CameraSource } from "@capacitor/camera";
import { LocalNotifications } from "@capacitor/local-notifications";
import {
  LayoutDashboard, Sprout, Activity, Droplets, Bell, Settings,
  Plus, Leaf, Menu, X, AlertTriangle, Brain, Camera as CameraIcon,
  LogOut, Search, Sun, Moon
} from "lucide-react";
import Reminders from "./components/Reminders";
import AIAssistant from "./components/AIAssistant";
import Dashboard from "./components/Dashboard";
import CommandPalette from "./components/CommandPalette";
import PlantMemory from "./components/PlantMemory";
import PlantIntelligence from "./components/PlantIntelligence";
import PlantOnboarding from "./components/PlantOnboarding";
import PlantCard from "./components/PlantCard";
import PrivacySettings from "./components/PrivacySettings";
import "./App.css";

const WateringChart = lazy(() => import("./components/WateringChart"));

const emptyPlantForm = {
  name: "",
  species: "",
  location: "Indoor",
  sunlight_preference: "",
  watering_interval_days: 7,
  notes: ""
};

const navigationItems = [
  { label: "Dashboard", icon: LayoutDashboard },
  { label: "My Plants", icon: Sprout },
  { label: "Monitoring", icon: Activity },
  { label: "Plant Intelligence", icon: Activity },
  { label: "AI Insights", icon: Brain },
  { label: "AI Assistant", icon: Brain },
  { label: "Irrigation", icon: Droplets },
  { label: "Disease Detection", icon: Leaf },
  { label: "Reminders", icon: Bell },
  { label: "Settings", icon: Settings }
];

function App() {
  const [user, setUser] = useState(() => {
    if (!localStorage.getItem("plantGuardianToken")) return null;
    try {
      return JSON.parse(localStorage.getItem("plantGuardianUser")) || null;
    } catch {
      localStorage.removeItem("plantGuardianToken");
      localStorage.removeItem("plantGuardianUser");
      return null;
    }
  });
  const [plants, setPlants] = useState([]);
  const [careRecords, setCareRecords] = useState([]);
  const [careLoadedFor, setCareLoadedFor] = useState(null);
  const [careAction, setCareAction] = useState("watering");
  const [careObservation, setCareObservation] = useState("");
  const [careNotes, setCareNotes] = useState("");
  const [careSaving, setCareSaving] = useState(false);
  const [aiSymptoms, setAiSymptoms] = useState([]);
  const [aiResult, setAiResult] = useState(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState("");
  const [dashboardStats, setDashboardStats] = useState({
    totalPlants: 0,
    totalWaterings: 0,
    pendingReminders: 0,
    completedReminders: 0,
    wateringHistory: [],
    plantHealth: []
  });
  const [recentActivities, setRecentActivities] = useState([]);
  const [memoryInsights, setMemoryInsights] = useState([]);
  const [reminders, setReminders] = useState([]);
  const [plantsLoadedUserId, setPlantsLoadedUserId] = useState(null);
  const [dashboardLoadedUserId, setDashboardLoadedUserId] = useState(null);
  const [active, setActive] = useState("Dashboard");
  const [dateFormat, setDateFormat] = useState(() =>
    localStorage.getItem("plantGuardianDateFormat") === "utc" ? "utc" : "local"
  );
  const [theme, setTheme] = useState(() =>
    localStorage.getItem("plantGuardianTheme") === "dark" ? "dark" : "light"
  );
  const [commandOpen, setCommandOpen] = useState(false);
  const [selected, setSelected] = useState(null);
  const [showForm, setShowForm] = useState(false);
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [intelligenceTarget, setIntelligenceTarget] = useState(null);
  const [plantForm, setPlantForm] = useState(emptyPlantForm);
  const [editingPlantId, setEditingPlantId] = useState(null);
  const [plantSaving, setPlantSaving] = useState(false);
  const [mobileMenu, setMobileMenu] = useState(false);
  const [leafImage, setLeafImage] = useState("");
  const [leafFile, setLeafFile] = useState(null);
  const [imageAnalysis, setImageAnalysis] = useState(null);
  const [imageAnalysisLoading, setImageAnalysisLoading] = useState(false);
  const [imageAnalysisError, setImageAnalysisError] = useState("");
  const [appError, setAppError] = useState("");
  const isNative = Capacitor.isNativePlatform();
  const backState = useRef({ active, showForm, mobileMenu });

  function handlePlantPhoto(file) {
    if (!file) return;

    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      setImageAnalysisError("Choose a JPG, PNG, or WEBP image.");
      setLeafFile(null);
      setLeafImage("");
      return;
    }

    if (file.size > 5 * 1024 * 1024) {
      setImageAnalysisError("Image must be no larger than 5 MB.");
      setLeafFile(null);
      setLeafImage("");
      return;
    }

    setLeafFile(file);
    setLeafImage(URL.createObjectURL(file));
    setImageAnalysis(null);
    setImageAnalysisError("");
  }

  async function handleCameraPhoto(photo) {
    if (!photo?.webPath) {
      throw new Error("The selected photo could not be opened.");
    }

    const response = await fetch(photo.webPath);
    if (!response.ok) {
      throw new Error("The selected photo could not be read.");
    }
    const blob = await response.blob();
    const format = photo.format === "png" ? "png" : "jpg";
    const type = blob.type || (format === "png" ? "image/png" : "image/jpeg");
    handlePlantPhoto(new File([blob], `plant-photo.${format}`, { type }));
  }

  const refreshDashboardStats = useCallback(async () => {
    const result = await apiRequest("/dashboard/stats");
    setDashboardStats(result.stats);
    setRecentActivities(result.recentActivities || []);
  }, []);

  const refreshReminders = useCallback(async () => {
    const result = await apiRequest("/reminders");
    setReminders(result.reminders || []);
  }, []);

  const refreshMemoryInsights = useCallback(async () => {
    const result = await apiRequest("/memory/insights");
    setMemoryInsights(result.insights || []);
  }, []);

  const refreshDashboard = useCallback(async () => {
    await Promise.all([
      refreshDashboardStats(),
      refreshReminders(),
      refreshMemoryInsights()
    ]);
  }, [refreshDashboardStats, refreshMemoryInsights, refreshReminders]);

  useEffect(() => {
    localStorage.setItem("plantGuardianTheme", theme);
  }, [theme]);

  useEffect(() => {
    if (!user) return undefined;
    function handleShortcut(event) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setCommandOpen(true);
      } else if (event.key === "Escape") {
        setCommandOpen(false);
      }
    }

    window.addEventListener("keydown", handleShortcut);
    return () => window.removeEventListener("keydown", handleShortcut);
  }, [user]);

  const loadCareRecords = useCallback(async (plantId, signal) => {
    if (!plantId) {
      setCareRecords([]);
      setCareLoadedFor(null);
      return;
    }

    try {
      const result = await apiRequest(`/care/${plantId}`, { signal });
      setCareRecords(result.records || []);
      setCareLoadedFor(plantId);
    } catch (error) {
      if (error.name !== "AbortError") {
        setAppError(error.message);
        setCareRecords([]);
        setCareLoadedFor(plantId);
      }
    }
  }, []);

  const logout = useCallback(() => {
    localStorage.removeItem("plantGuardianToken");
    localStorage.removeItem("plantGuardianUser");
    setUser(null);
    setPlants([]);
    setCareRecords([]);
    setMemoryInsights([]);
    setCareLoadedFor(null);
    setPlantsLoadedUserId(null);
    setDashboardLoadedUserId(null);
    setSelected(null);
    setActive("Dashboard");
    setAiSymptoms([]);
    setAiResult(null);
    setAiError("");
    setLeafFile(null);
    setLeafImage("");
    setImageAnalysis(null);
    setImageAnalysisLoading(false);
    setImageAnalysisError("");
    setShowForm(false);
    setShowOnboarding(false);
    setIntelligenceTarget(null);
    setDashboardStats({
      totalPlants: 0,
      totalWaterings: 0,
      pendingReminders: 0,
      completedReminders: 0,
      wateringHistory: [],
      plantHealth: []
    });
    setRecentActivities([]);
    setReminders([]);
    setCommandOpen(false);
    setAppError("");
  }, []);

  useEffect(() => {
    const handleUnauthorized = () => logout();
    window.addEventListener("plantguardian:unauthorized", handleUnauthorized);
    return () => window.removeEventListener("plantguardian:unauthorized", handleUnauthorized);
  }, [logout]);

  useEffect(() => {
    backState.current = { active, showForm, showOnboarding, mobileMenu };
  }, [active, showForm, showOnboarding, mobileMenu]);

  useEffect(() => {
    if (!isNative) return undefined;

    const listener = CapacitorApp.addListener("backButton", ({ canGoBack }) => {
      const state = backState.current;
      if (state.showOnboarding) {
        setShowOnboarding(false);
      } else if (state.showForm) {
        setShowForm(false);
      } else if (state.mobileMenu) {
        setMobileMenu(false);
      } else if (state.active !== "Dashboard") {
        setActive("Dashboard");
      } else if (canGoBack) {
        window.history.back();
      } else {
        void CapacitorApp.exitApp();
      }
    });

    return () => {
      void listener.then(handle => handle.remove());
    };
  }, [isNative]);

  useEffect(() => {
    if (!isNative) return undefined;

    const listener = CapacitorApp.addListener("appRestoredResult", event => {
      if (event.pluginId !== "Camera" || event.methodName !== "getPhoto") return;
      if (!event.success) {
        const message = event.error?.message || "";
        if (!/cancel/i.test(message)) {
          setImageAnalysisError(message || "Could not restore the selected photo.");
        }
        return;
      }

      void handleCameraPhoto(event.data).catch(error => {
        setImageAnalysisError(error.message || "Could not restore the selected photo.");
      });
    });

    return () => {
      void listener.then(handle => handle.remove());
    };
  }, [isNative]);

  useEffect(() => {
    if (!isNative) return undefined;

    const listener = LocalNotifications.addListener(
      "localNotificationActionPerformed",
      () => {
        setActive("Reminders");
        setMobileMenu(false);
      }
    );

    return () => {
      void listener.then(handle => handle.remove());
    };
  }, [isNative]);

  useEffect(() => {
    if (!leafImage) return undefined;
    return () => URL.revokeObjectURL(leafImage);
  }, [leafImage]);

useEffect(() => {
  if (!user) return;
  let active = true;

  async function loadPlants() {
    try {
      const result = await apiRequest("/plants");
      if (!active) return;
      setPlants(result.plants || []);
      setPlantsLoadedUserId(user.id);
      setSelected(current =>
        result.plants?.some(plant => plant.id === current)
          ? current
          : result.plants?.[0]?.id || null
      );
    } catch (error) {
      if (active) {
        setAppError(error.message);
        setPlantsLoadedUserId(user.id);
      }
    }
  }

  async function loadStats() {
    try {
      await refreshDashboard();
    } catch (error) {
      if (active) setAppError(error.message);
    } finally {
      if (active) setDashboardLoadedUserId(user.id);
    }
  }

  loadPlants();
  loadStats();
  return () => { active = false; };
}, [user, refreshDashboard]);
useEffect(() => {
  if (!user || !selected) return undefined;

  const controller = new AbortController();
  let active = true;
  apiRequest(`/care/${selected}`, { signal: controller.signal })
    .then(result => {
      if (active) {
        setCareRecords(result.records || []);
        setCareLoadedFor(selected);
      }
    })
    .catch(error => {
      if (active && error.name !== "AbortError") {
        setAppError(error.message);
        setCareRecords([]);
        setCareLoadedFor(selected);
      }
    });

  return () => {
    active = false;
    controller.abort();
  };
}, [user, selected]);

if (!user) {
  return <Auth onAuthenticated={setUser} />;
}
    const currentPlant = plants.find(p => p.id === selected) || plants[0] || null;
    const dashboardLoading = plantsLoadedUserId !== user.id || dashboardLoadedUserId !== user.id;
async function addCareRecord(e) {
  e.preventDefault();

  if (!selected) {
    setAppError("Please select a plant first.");
    return;
  }

  setCareSaving(true);

  try {
    await apiRequest(`/care/${selected}`, {
      method: "POST",
      body: JSON.stringify({
        action_type: careAction,
        observation: careObservation,
        notes: careNotes
      })
    });

    setCareObservation("");
    setCareNotes("");

    await loadCareRecords(selected);

    await refreshDashboard();

    setAppError("");
  } catch (error) {
    setAppError(error.message);
  } finally {
    setCareSaving(false);
  }
}
function selectPlant(plantId) {
  setSelected(plantId);
  setCareRecords([]);
  setCareLoadedFor(null);
  setAiResult(null);
  setAiSymptoms([]);
  setImageAnalysis(null);
  setImageAnalysisError("");
  setLeafFile(null);
  setLeafImage("");
}
async function runAIAnalysis() {
  if (!selected) {
    setAiError("Please select a plant first.");
    return;
  }

  setAiLoading(true);
  setAiError("");
  setAiResult(null);

  try {
    const result = await apiRequest(`/ai/${selected}/analyze`, {
      method: "POST",
      body: JSON.stringify({
        symptoms: aiSymptoms
      })
    });

    setAiResult(result);
  } catch (error) {
    setAiError(error.message);
  } finally {
    setAiLoading(false);
  }
}

async function choosePlantPhoto() {
  setImageAnalysisError("");
  try {
    const photo = await Camera.getPhoto({
      source: CameraSource.Prompt,
      resultType: CameraResultType.Uri,
      quality: 90,
      correctOrientation: true
    });
    await handleCameraPhoto(photo);
  } catch (error) {
    if (!/cancel/i.test(error?.message || "")) {
      setImageAnalysisError(error.message || "Could not open the camera or gallery.");
    }
  }
}

async function runImageAnalysis() {
  if (!selected) {
    setImageAnalysisError("Please select a plant first.");
    return;
  }

  if (!leafFile) {
    setImageAnalysisError("Please upload a plant photo first.");
    return;
  }

  setImageAnalysisLoading(true);
  setImageAnalysisError("");
  setImageAnalysis(null);

  try {
    const formData = new FormData();
    formData.append("image", leafFile);
    formData.append("symptoms", JSON.stringify(aiSymptoms));

    const data = await apiRequest(`/ai/${selected}/image-analysis`, {
      method: "POST",
      body: formData
    });
    setImageAnalysis(data);
  } catch (error) {
    setImageAnalysisError(error.message);
  } finally {
    setImageAnalysisLoading(false);
  }
}

function openPlantForm(plant = null, manual = false) {
  if (!plant && !manual) { setShowOnboarding(true); return; }
  setEditingPlantId(plant?.id || null);
  setPlantForm(plant ? {
    name: plant.name || "",
    species: plant.species || "",
    location: plant.location || "Indoor",
    sunlight_preference: plant.sunlight_preference || "",
    watering_interval_days: plant.watering_interval_days || 7,
    notes: plant.notes || ""
  } : { ...emptyPlantForm });
  setShowForm(true);
}

function finishOnboarding(plant) {
  setPlants(previous => previous.some(p => p.id === plant.id) ? previous : [...previous, plant]);
  selectPlant(plant.id);
  setShowOnboarding(false);
  setActive("My Plants");
  refreshDashboard().catch(error => setAppError(error.message));
}

async function addPlant(e) {
  e.preventDefault();
  if (!plantForm.name.trim()) return;

  setPlantSaving(true);
  try {
    const result = await apiRequest(
      editingPlantId ? `/plants/${editingPlantId}` : "/plants",
      {
        method: editingPlantId ? "PUT" : "POST",
        body: JSON.stringify({
          ...plantForm,
          name: plantForm.name.trim(),
          species: plantForm.species.trim() || null,
          location: plantForm.location.trim() || null,
          sunlight_preference: plantForm.sunlight_preference.trim() || null,
          notes: plantForm.notes.trim() || null,
          watering_interval_days: Number(plantForm.watering_interval_days)
        })
      }
    );

    setPlants(previous => editingPlantId
      ? previous.map(plant => plant.id === editingPlantId ? result.plant : plant)
      : [...previous, result.plant]
    );
    selectPlant(result.plant.id);
    setPlantForm({ ...emptyPlantForm });
    setEditingPlantId(null);
    setShowForm(false);
    setActive("My Plants");
    await refreshDashboard();
    setAppError("");
  } catch (error) {
    setAppError(error.message);
  } finally {
    setPlantSaving(false);
  }
}

async function removePlant(id) {
  if (!window.confirm("Delete this plant and its care history?")) return;

  try {
    await apiRequest(`/plants/${id}`, {
      method: "DELETE"
    });

    const next = plants.filter(p => p.id !== id);
    setPlants(next);
    if (selected === id) {
      if (next.length) selectPlant(next[0].id);
      else {
        setSelected(null);
        setCareRecords([]);
        setCareLoadedFor(null);
      }
    }
    await refreshDashboard();
  } catch (error) {
    setAppError(error.message);
  }
}
    return (
      <div className={`app-shell ${isNative ? "native-shell" : ""}`} data-theme={theme}>
        <aside className={`sidebar ${mobileMenu ? "sidebar-open" : ""}`}>
          <div className="brand">
            <div className="brand-icon"><Sprout size={25} /></div>
            <div><strong>Plant Guardian</strong><small>SMART PLANT CARE</small></div>
            <button className="mobile-close" onClick={() => setMobileMenu(false)}><X /></button>
          </div>

          <p className="nav-label">WORKSPACE</p>
          {navigationItems.map(({ label, icon: Icon }) => (
            <button type="button" key={label} className={`nav-link ${active === label ? "active" : ""}`}
              aria-current={active === label ? "page" : undefined}
              onClick={() => { if (label === "Plant Intelligence") setIntelligenceTarget(null); setActive(label); setMobileMenu(false); }}>
              <Icon size={19} /> {label}
            </button>
          ))}

          <div className="sidebar-bottom">
            <div className="profile">
              <div className="avatar">{user.name?.slice(0, 2).toUpperCase() || "PG"}</div>
              <div><strong>{user.name}</strong><small>{user.email}</small></div>
            </div>
            <button className="nav-link" onClick={() => {
              logout();
            }}><LogOut size={18} /> Log out</button>
          </div>
        </aside>

        {mobileMenu && (
          <button
            type="button"
            className="mobile-overlay"
            aria-label="Close navigation"
            onClick={() => setMobileMenu(false)}
          />
        )}

        <main className="main-area">
          <header className="topbar">
            <button type="button" className="mobile-menu" aria-label="Open navigation" onClick={() => setMobileMenu(true)}><Menu /></button>
            <div><span className="breadcrumb">Workspace / </span><strong>{active}</strong></div>
            <div className="top-actions">
              <button type="button" className="search-trigger" aria-label="Search pages and plants" onClick={() => setCommandOpen(true)}>
                <Search size={16} /><span>Search pages and plants</span><kbd>Ctrl K</kbd>
              </button>
              <button
                type="button"
                className="icon-button theme-toggle"
                aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} theme`}
                title={`Switch to ${theme === "dark" ? "light" : "dark"} theme`}
                onClick={() => setTheme(value => value === "dark" ? "light" : "dark")}
              >
                {theme === "dark" ? <Sun size={18} /> : <Moon size={18} />}
              </button>
              <button
                type="button"
                className="icon-button reminder-trigger"
                aria-label={`Reminders, ${dashboardStats.pendingReminders} pending`}
                title="Reminders"
                onClick={() => setActive("Reminders")}
              >
                <Bell size={19} />
                {dashboardStats.pendingReminders > 0 && <span className="notification-count">{dashboardStats.pendingReminders}</span>}
              </button>
            </div>
          </header>

          <section className="content">
            {active !== "Dashboard" && (
              <div className="welcome-row">
                <div>
                  <p className="eyebrow">YOUR GARDEN CHECK-IN</p>
                  <h1>{active}</h1>
                  <p className="subheading">Monitor plant health and make smarter care decisions.</p>
                </div>
                <button type="button" className="primary-button" onClick={() => openPlantForm()}><Plus size={18} /> Add a plant</button>
              </div>
            )}
            {appError && <p className="auth-error" role="alert">{appError}</p>}
            {!plants.length && active !== "Dashboard" && active !== "My Plants" && active !== "Reminders" && active !== "Settings" && active !== "AI Assistant" && active !== "Plant Intelligence" && (
              <div className="notice">
                <Sprout size={18} />
                <span>Your garden is empty. Add a plant to start tracking care and receive personalized guidance.</span>
              </div>
            )}
            {active === "Dashboard" && (
              <Dashboard
                user={user}
                plants={plants}
                stats={dashboardStats}
                loading={dashboardLoading}
                activities={recentActivities}
                memoryInsights={memoryInsights}
                reminders={reminders}
                dateFormat={dateFormat}
                WateringChart={WateringChart}
                onAddPlant={() => openPlantForm()}
                onNavigate={label => setActive(label)}
                onSelectPlant={plantId => {
                  selectPlant(plantId);
                  setActive("Monitoring");
                }}
                onRefresh={refreshDashboard}
              />
            )}
            {active === "Plant Intelligence" && <PlantIntelligence key={intelligenceTarget?.id || "default"} plants={plants}
              initialPlantId={intelligenceTarget?.id} initialView={intelligenceTarget?.view} />}

            
  {active === "My Plants" && (
    <section className="panel">
      <h3>Manage your plants</h3>
      {plants.length === 0 ? (
        <div className="empty-panel">
          <Sprout size={34} />
          <p>Your garden is empty. Add your first plant to begin tracking care.</p>
        </div>
      ) : (
        <>
<div className="care-form">
  <h3>Record Plant Care</h3>
  <p>Save a care activity for your selected plant.</p>

  <form onSubmit={addCareRecord}>
    <label>
      Select activity
      <select
        value={careAction}
        onChange={e => setCareAction(e.target.value)}
      >
        <option value="watering">Watering</option>
        <option value="fertilizing">Fertilizing</option>
        <option value="pruning">Pruning</option>
        <option value="repotting">Repotting</option>
        <option value="observation">General observation</option>
      </select>
    </label>

    <label>
      Observation
      <input
        value={careObservation}
        onChange={e => setCareObservation(e.target.value)}
        placeholder="Example: Soil was dry"
      />
    </label>

    <label>
      Notes
      <textarea
        value={careNotes}
        onChange={e => setCareNotes(e.target.value)}
        placeholder="Additional care details..."
      />
    </label>

    <button type="submit" disabled={careSaving || !selected}>
      {careSaving ? "Saving..." : "Save Care Record"}
    </button>
  </form>
</div>  
      <div className="botanical-card-grid">{plants.map(p => <PlantCard key={p.id} plant={p}
        selected={selected === p.id} onSelect={() => { selectPlant(p.id); setAiResult(null); setAiSymptoms([]); }}
        onEdit={() => openPlantForm(p)} onRemove={() => removePlant(p.id)} />)}</div>
        </>
      )}
    </section>
  )}


  {active === "Monitoring" && currentPlant && (
    <PlantMemory
      plantId={currentPlant.id}
      plant={currentPlant}
      dateFormat={dateFormat}
      onPlantUpdated={updated => {
        setPlants(previous =>
          previous.map(item => item.id === updated.id ? updated : item)
        );
        refreshDashboard().catch(error => setAppError(error.message));
      }}
    />
  )}

  {active === "Irrigation" && currentPlant && (
  <section className="panel">
    <div className="panel-heading">
      <div>
        <h3><Droplets size={20} /> Watering Management</h3>
        <p>Watering schedule for {currentPlant.name}</p>
      </div>
      <span className="tag">CARE TRACKING</span>
    </div>

    <div className="reason-list">
      <div>
        <span>Selected plant</span>
        <strong>{currentPlant.name}</strong>
      </div>

      <div>
        <span>Watering interval</span>
        <strong>{currentPlant.watering_interval_days || 7} days</strong>
      </div>

      <div>
        <span>Last watering</span>
        <strong>
          {careLoadedFor !== currentPlant.id
            ? "Loading..."
            : careRecords.find(record => record.action_type === "watering")
            ? formatDate(
                careRecords.find(record => record.action_type === "watering").created_at,
                dateFormat
              )
            : "No record yet"}
        </strong>
      </div>

      <div>
        <span>Total watering records</span>
        <strong>
          {careLoadedFor === currentPlant.id
            ? careRecords.filter(record => record.action_type === "watering").length
            : "—"}
        </strong>
      </div>
    </div>

    <div className="notice">
      <Droplets size={20} />
      <span>
        Watering recommendations are based on your recorded care history
        and the plant's configured watering interval. Always check the soil
        before watering.
      </span>
    </div>

    <button
      className="primary-btn"
      onClick={() => setActive("My Plants")}
    >
      <Plus size={18} />
      Record watering activity
    </button>

    <p className="disclaimer">
      This application tracks manual watering records. It does not control
      a physical pump or measure soil moisture.
    </p>
  </section>
)}
{active === "AI Insights" && currentPlant && (
  <section className="panel">
    <div className="panel-heading">
      <div>
        <h3><Brain size={20} /> AI Plant Health Analysis</h3>
        <p>Assess the condition of {currentPlant.name}</p>
      </div>
      <span className="tag">CARE INTELLIGENCE</span>
    </div>

    <h3>Select observed symptoms</h3>
    <p>Select any symptoms you have noticed on your plant.</p>

    <div className="symptom-grid">
      {[
        "yellow leaves",
        "brown tips",
        "wilting",
        "spots",
        "drooping leaves",
        "curling leaves",
        "white powder",
        "mold on soil",
        "pests",
        "root rot"
      ].map(symptom => (
        <label key={symptom} className="symptom-option">
          <input
            type="checkbox"
            checked={aiSymptoms.includes(symptom)}
            onChange={e => {
              setAiSymptoms(previous =>
                e.target.checked
                  ? [...previous, symptom]
                  : previous.filter(item => item !== symptom)
              );
            }}
          />
          {symptom.charAt(0).toUpperCase() + symptom.slice(1)}
        </label>
      ))}
    </div>

    <button
      className="primary-btn"
      onClick={runAIAnalysis}
      disabled={aiLoading}
    >
      <Brain size={18} />
      {aiLoading ? "Analyzing plant..." : "Analyze Plant Health"}
    </button>

    {aiError && (
      <p className="auth-error">{aiError}</p>
    )}

    {aiResult && (
      <div className="ai-results">
        <h3>Analysis Results</h3>

        <div className="reason-list">
          <div>
            <span>Plant</span>
            <strong>{aiResult.plant.name}</strong>
          </div>

          <div>
            <span>Health score</span>
            <strong>{aiResult.analysis.healthScore}/100</strong>
          </div>

          <div>
            <span>Health status</span>
            <strong>{aiResult.analysis.healthStatus}</strong>
          </div>

          <div>
            <span>Analysis method</span>
            <strong>{aiResult.analysisType}</strong>
          </div>
        </div>

        <h3>Recommendations</h3>

        {aiResult.analysis.recommendations.map((item, index) => (
          <div className="notice" key={index}>
            <Sprout size={19} />
            <span>
              <strong>{item.category}</strong>
              <br />
              {item.message}
            </span>
          </div>
        ))}
      </div>
    )}
  </section>
)}

{active === "Disease Detection" && currentPlant && (
  <section className="panel">
    <div className="panel-heading">
      <div>
        <h3><Leaf size={20} /> Plant Health Assessment</h3>
        <p>Review recorded symptoms and optional photo-based AI triage separately.</p>
      </div>
      <span className="tag">PLANT DOCTOR</span>
    </div>

    <div className="notice">
      <AlertTriangle size={20} />
      <span>
        Select the symptoms visible on {currentPlant.name}.
        Symptom-only results are rule-based guidance, not an AI diagnosis.
        Photo results are uncertain AI-generated triage, not a confirmed
        diagnosis or laboratory finding.
      </span>
    </div>

    <h3>What symptoms can you see?</h3>

    <div className="symptom-grid">
      {[
        "yellow leaves",
        "brown tips",
        "wilting",
        "spots",
        "drooping leaves",
        "curling leaves",
        "white powder",
        "mold on soil",
        "pests",
        "root rot"
      ].map(symptom => (
        <label key={symptom} className="symptom-option">
          <input
            type="checkbox"
            checked={aiSymptoms.includes(symptom)}
            onChange={e => {
              setAiSymptoms(previous =>
                e.target.checked
                  ? [...previous, symptom]
                  : previous.filter(item => item !== symptom)
              );
              setAiResult(null);
            }}
          />
          {symptom.charAt(0).toUpperCase() + symptom.slice(1)}
        </label>
      ))}
    </div>

<div className="panel" style={{ marginTop: "24px" }}>
  <h3>AI Plant Doctor photo assessment</h3>
  <p>Take a clear photo of the affected plant or leaf. Your current photo,
    selected symptoms, plant profile, recent care and health history, and up to
    two saved reference photos are sent to Google Gemini to provide this
    assessment.</p>

  {isNative && (
    <button
      type="button"
      className="primary-btn"
      onClick={choosePlantPhoto}
    >
      <CameraIcon size={17} /> Camera or gallery
    </button>
  )}

  <input
    type="file"
    accept="image/jpeg,image/png,image/webp"
    capture="environment"
    className={isNative ? "native-file-input" : ""}
    onChange={e => {
      const file = e.target.files?.[0];
      handlePlantPhoto(file);
      e.target.value = "";
    }}
  />

  {leafImage && (
    <div className="leaf-preview">
      <img
        src={leafImage}
        alt="Plant leaf preview"
        style={{ maxWidth: "250px", marginTop: "15px", borderRadius: "12px" }}
      />

      <button
        type="button"
        className="secondary-button"
        onClick={() => {
          setLeafFile(null);
          setLeafImage("");
        }}
      >
        Remove Photo
      </button>
    </div>
  )}
</div>

<button
  className="primary-btn"
  onClick={runImageAnalysis}
  disabled={!leafFile || imageAnalysisLoading}
  style={{ marginTop: "15px" }}
>
  <Brain size={18} />
  {imageAnalysisLoading
    ? "Assessing Photo..."
    : "Run AI Plant Doctor"}
</button>

{imageAnalysisError && (
  <p className="auth-error">{imageAnalysisError}</p>
)}

{imageAnalysis && (
  <div className="ai-results">
    <h3>AI Plant Doctor results</h3>
    <p>{imageAnalysis.analysis.summary}</p>

    <div className="reason-list">
      <div>
        <span>Plant identification</span>
        <strong>
          {imageAnalysis.analysis.plantIdentification}
          {imageAnalysis.analysis.scientificName !== "Unknown"
            ? ` (${imageAnalysis.analysis.scientificName})`
            : ""}
        </strong>
      </div>
      <div>
        <span>Condition</span>
        <strong>{imageAnalysis.analysis.condition}</strong>
      </div>
      <div>
        <span>Possible issue</span>
        <strong>{imageAnalysis.analysis.possibleIssue}</strong>
      </div>
      <div>
        <span>Severity</span>
        <strong>{imageAnalysis.analysis.severity}</strong>
      </div>
    </div>

    <p className="subheading">
      <strong>Identification uncertainty:</strong>{" "}
      {imageAnalysis.analysis.identificationUncertainty}
    </p>
    <p className="subheading">
      Identification confidence is an uncalibrated AI estimate, not a
      scientific probability:{" "}
      {imageAnalysis.analysis.identificationConfidence === null
        ? "not estimated"
        : `${Math.round(imageAnalysis.analysis.identificationConfidence * 100)}%`}
    </p>

    <h3>Visible evidence</h3>
    <p>{imageAnalysis.analysis.visualEvidence}</p>
    <h3>Possible causes to consider</h3>
    {imageAnalysis.analysis.possibleCauses.length === 0
      ? <p>No specific cause was supported by the available evidence.</p>
      : imageAnalysis.analysis.possibleCauses.map((cause, index) => (
        <div className="notice" key={`${cause.category}-${cause.name}-${index}`}>
          <Sprout size={19} />
          <span>
            <strong>{cause.category}: {cause.name}</strong>
            <br />{cause.explanation}
            <br /><strong>Evidence:</strong> {cause.evidence}
          </span>
        </div>
      ))}

    <h3>Comparison with saved photos</h3>
    <p>{imageAnalysis.analysis.visualComparison}</p>
    <p className="subheading">
      Reviewed {imageAnalysis.memoryComparison.previousAssessmentsReviewed.length}
      {" "}previous health assessment(s) and{" "}
      {imageAnalysis.memoryComparison.careRecordsReviewed} care record(s);
      compared {imageAnalysis.memoryComparison.previousPhotosCompared} saved
      photo(s). History is context, not proof of cause or treatment effect.
    </p>
    <h3>Recorded health history considered</h3>
    {imageAnalysis.memoryComparison.previousAssessmentsReviewed.length === 0
      ? <p>No previous health assessments or diagnoses were recorded.</p>
      : (
        <ul>
          {imageAnalysis.memoryComparison.previousAssessmentsReviewed.map(record => (
            <li key={record.id}>
              {record.sourceType === "ai_generated"
                ? "Previous AI assessment"
                : record.sourceType === "rule_based"
                  ? "Previous rule-based assessment"
                  : "Recorded health assessment"}
              {" - "}{record.summary} ({record.occurredAt})
            </li>
          ))}
        </ul>
      )}

    <h3>Recommended next steps</h3>
    {imageAnalysis.analysis.recommendedActions.length === 0
      ? <p>No action was recommended from the available evidence.</p>
      : imageAnalysis.analysis.recommendedActions.map((item, index) => (
      <div className="notice" key={index}>
        <Sprout size={19} />
        <span>
          <strong>{item.action}</strong> ({item.urgency})
          <br />{item.rationale}
          <br /><strong>Precautions:</strong> {item.precautions}
          <br /><strong>Reassess:</strong> {item.reassessAfter}
        </span>
      </div>
    ))}
    {imageAnalysis.analysis.needsMorePhotos && (
      <p className="subheading">
        <strong>More photos requested:</strong>{" "}
        {imageAnalysis.analysis.requestedPhotoAngles.join(", ") ||
          "Capture clear views of the whole plant and affected areas."}
      </p>
    )}
    <h3>When to seek expert help</h3>
    <p>{imageAnalysis.analysis.expertAttention}</p>
    {imageAnalysis.analysis.treatmentPrecautions.length > 0 && (
      <>
        <h3>Treatment precautions</h3>
        {imageAnalysis.analysis.treatmentPrecautions.map((item, index) => (
          <p key={index}>{item}</p>
        ))}
      </>
    )}

    <p className="subheading">
      <strong>Limitations:</strong> {imageAnalysis.analysis.limitations}
    </p>
    <p className="subheading">
      Possible causes are unconfirmed visual estimates. The saved report is
      recorded as AI-generated and does not establish a diagnosis or causation.
    </p>
  </div>
)}
  
    <button
      className="primary-btn"
      onClick={runAIAnalysis}
      disabled={aiLoading}
    >
      <Brain size={18} />
      {aiLoading ? "Checking symptoms..." : "Detect Plant Health Issues"}
    </button>

    {aiError && (
      <p className="auth-error">{aiError}</p>
    )}

    {aiResult && (
      <div className="ai-results">
        <h3>Detection Results</h3>

        <div className="reason-list">
          <div>
            <span>Plant</span>
            <strong>{aiResult.plant.name}</strong>
          </div>
          <div>
            <span>Health score</span>
            <strong>{aiResult.analysis.healthScore}/100</strong>
          </div>
          <div>
            <span>Health status</span>
            <strong>{aiResult.analysis.healthStatus}</strong>
          </div>
        </div>

        <h3>Care recommendations</h3>

        {aiResult.analysis.recommendations.map((item, index) => (
          <div className="notice" key={index}>
            <Sprout size={19} />
            <span>
              <strong>{item.category}</strong>
              <br />
              {item.message}
            </span>
          </div>
        ))}
      </div>
    )}
  </section>
)}

{active === "Reminders" && (
  <Reminders plants={plants} onChange={refreshDashboard} dateFormat={dateFormat} />
)}

{active === "AI Assistant" && <AIAssistant plants={plants}
  onAddPlant={() => openPlantForm()}
  onOpenPlant={(id, view) => { setIntelligenceTarget({ id, view }); setActive("Plant Intelligence"); }}
  onChanged={plant => setPlants(current => current.map(p => p.id === plant.id ? plant : p))}
  onCareRecorded={() => refreshDashboard().catch(error => setAppError(error.message))} />}

{!currentPlant && ["Monitoring", "AI Insights", "Irrigation", "Disease Detection"].includes(active) && (
  <section className="page-empty">
    <span><Sprout size={24} /></span>
    <h2>Add a plant to get started</h2>
    <p>This workspace uses your saved plant profile and care history. Add a plant to see relevant information here.</p>
    <button type="button" className="primary-button" onClick={() => openPlantForm()}>
      <Plus size={17} /> Add a plant
    </button>
  </section>
)}

{active === "Settings" && (
  <section className="panel settings-panel">
    <div className="panel-heading">
      <div>
        <h3>Account and application settings</h3>
        <p>Manage your signed-in account and session.</p>
      </div>
    </div>
    <div className="reason-list">
      <div><span>Name</span><strong>{user.name}</strong></div>
      <div><span>Email</span><strong>{user.email}</strong></div>
      <div><span>Data storage</span><strong>SQLite database</strong></div>
      <div><span>Monitoring</span><strong>Manual care records only</strong></div>
    </div>
    <label className="settings-preference">
      Date and time display
      <select
        value={dateFormat}
        onChange={event => {
          setDateFormat(event.target.value);
          localStorage.setItem("plantGuardianDateFormat", event.target.value);
        }}
      >
        <option value="local">Use this device&apos;s local time</option>
        <option value="utc">UTC</option>
      </select>
    </label>
    <label className="settings-preference">
      Appearance
      <select value={theme} onChange={event => setTheme(event.target.value)}>
        <option value="light">Light theme</option>
        <option value="dark">Dark theme</option>
      </select>
    </label>
    <p className="disclaimer">
      Your plant records are stored by the application server. Care tracking does not use physical sensors or automate watering.
    </p>
    <PrivacySettings user={user} onAccountDeleted={logout} />
    <button className="secondary-button" onClick={() => {
      logout();
    }}>
      <LogOut size={17} /> Log out
    </button>
  </section>
)}
          </section>
          {isNative && (
            <nav className="mobile-bottom-nav" aria-label="Main navigation">
              {[
                ["Dashboard", LayoutDashboard],
                ["My Plants", Sprout],
                ["AI Assistant", Brain],
                ["Reminders", Bell]
              ].map(([label, Icon]) => (
                <button
                  type="button"
                  key={label}
                  className={active === label ? "active" : ""}
                  onClick={() => {
                    setActive(label);
                    setMobileMenu(false);
                  }}
                >
                  <Icon size={19} />
                  <span>{label === "My Plants" ? "Garden" : label === "AI Assistant" ? "Assistant" : label}</span>
                </button>
              ))}
              <button
                type="button"
                className={mobileMenu ? "active" : ""}
                onClick={() => setMobileMenu(true)}
              >
                <Menu size={19} />
                <span>More</span>
              </button>
            </nav>
          )}
          <footer>Plant Guardian · Software-based plant care tracking</footer>
        </main>

        {showOnboarding && <PlantOnboarding onClose={() => setShowOnboarding(false)}
          onManual={() => { setShowOnboarding(false); openPlantForm(null, true); }}
          onSaved={finishOnboarding} />}
        {showForm && <div className="modal-backdrop" onClick={() => setShowForm(false)}>
          <form className="modal" onSubmit={addPlant} onClick={e => e.stopPropagation()}>
            <h2>{editingPlantId ? "Edit plant" : "Add a new plant"}</h2>
            <p>Keep plant profile details up to date for more useful care guidance.</p>
            <label>Plant name
              <input value={plantForm.name} maxLength={120} onChange={e => setPlantForm({ ...plantForm, name: e.target.value })} placeholder="e.g. Aloe Vera" required />
            </label>
            <label>Species
              <input value={plantForm.species} maxLength={120} onChange={e => setPlantForm({ ...plantForm, species: e.target.value })} placeholder="Optional" />
            </label>
            <label>Location
              <select value={plantForm.location} onChange={e => setPlantForm({ ...plantForm, location: e.target.value })}>
                <option>Indoor</option><option>Outdoor</option><option>Balcony</option><option>Greenhouse</option>
              </select>
            </label>
            <label>Sunlight preference
              <input value={plantForm.sunlight_preference} maxLength={120} onChange={e => setPlantForm({ ...plantForm, sunlight_preference: e.target.value })} placeholder="e.g. Bright indirect light" />
            </label>
            <label>Watering interval (days)
              <input type="number" min="1" max="365" value={plantForm.watering_interval_days} onChange={e => setPlantForm({ ...plantForm, watering_interval_days: e.target.value })} required />
            </label>
            <label>Care notes
              <textarea value={plantForm.notes} maxLength={2000} onChange={e => setPlantForm({ ...plantForm, notes: e.target.value })} rows={3} />
            </label>
            <div className="modal-actions">
              <button type="button" className="secondary-button" onClick={() => setShowForm(false)}>Cancel</button>
              <button className="primary-button" disabled={plantSaving}>
                {plantSaving ? "Saving..." : editingPlantId ? "Save changes" : "Add plant"}
              </button>
            </div>
          </form>
        </div>}
        <CommandPalette
          open={commandOpen}
          onClose={() => setCommandOpen(false)}
          navigation={navigationItems}
          plants={plants}
          onNavigate={label => {
            setActive(label);
            setMobileMenu(false);
          }}
          onSelectPlant={plantId => {
            selectPlant(plantId);
            setActive("Monitoring");
            setMobileMenu(false);
          }}
        />
      </div>
    );
  }

  export default App;
