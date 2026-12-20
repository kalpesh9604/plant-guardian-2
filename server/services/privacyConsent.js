const DISCLOSURE_VERSION = "1";
const PROVIDER = "google_gemini";

const purposes = {
  gemini_chat: {
    label: "AI Assistant messages",
    dataCategories: [
      "Current chat message and up to 20 saved messages in this conversation",
      "Selected plant profile and up to 5 recent care records when a plant is attached"
    ],
    retention: "Plant Guardian stores saved chat messages until you delete the conversation or account. Provider handling is governed by Google's current terms and settings."
  },
  gemini_image: {
    label: "AI Plant Doctor photo assessment",
    dataCategories: [
      "Selected plant photo and symptoms you entered",
      "Plant profile, up to 20 relevant memory records, and up to 8 care records",
      "Up to 2 saved reference photos for comparison"
    ],
    retention: "Plant Guardian stores a successful assessment and its image in your plant memory until you delete the plant or account. Provider handling is governed by Google's current terms and settings."
  }
};

function getConsent(db, userId, purpose) {
  return Boolean(db.prepare(`
    SELECT 1 FROM user_privacy_consents
    WHERE user_id = ? AND purpose = ? AND provider = ?
      AND enabled = 1 AND disclosure_version = ?
  `).get(userId, purpose, PROVIDER, DISCLOSURE_VERSION));
}

function listConsents(db, userId) {
  const saved = new Map(db.prepare(`
    SELECT purpose, enabled, disclosure_version, updated_at
    FROM user_privacy_consents
    WHERE user_id = ? AND provider = ?
  `).all(userId, PROVIDER).map(row => [row.purpose, row]));

  const history = db.prepare(`
    SELECT id, purpose, enabled, disclosure_version, recorded_at
    FROM privacy_consent_history
    WHERE user_id = ? AND provider = ?
    ORDER BY recorded_at DESC, id DESC
    LIMIT 50
  `).all(userId, PROVIDER);

  return {
    consents: Object.entries(purposes).map(([purpose, definition]) => {
      const current = saved.get(purpose);
      return {
        purpose,
        label: definition.label,
        provider: PROVIDER,
        enabled: Boolean(current?.enabled) &&
          current.disclosure_version === DISCLOSURE_VERSION,
        disclosureVersion: current?.disclosure_version || DISCLOSURE_VERSION,
        updatedAt: current?.updated_at || null,
        dataCategories: definition.dataCategories,
        retention: definition.retention,
        revocationNote: "You can revoke consent at any time. Revocation prevents future requests; it cannot recall data already sent to the provider."
      };
    }),
    history
  };
}

function setConsent(db, userId, purpose, enabled) {
  const definition = purposes[purpose];
  if (!definition || typeof enabled !== "boolean") {
    throw new TypeError("Invalid consent update.");
  }

  const current = db.prepare(`
    SELECT enabled, disclosure_version FROM user_privacy_consents
    WHERE user_id = ? AND purpose = ?
  `).get(userId, purpose);
  if (
    current &&
    Boolean(current.enabled) === enabled &&
    current.disclosure_version === DISCLOSURE_VERSION
  ) {
    return listConsents(db, userId);
  }

  const update = db.transaction(() => {
    db.prepare(`
      INSERT INTO user_privacy_consents (
        user_id, purpose, provider, enabled, disclosure_version, updated_at
      ) VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
      ON CONFLICT(user_id, purpose) DO UPDATE SET
        provider = excluded.provider,
        enabled = excluded.enabled,
        disclosure_version = excluded.disclosure_version,
        updated_at = CURRENT_TIMESTAMP
    `).run(userId, purpose, PROVIDER, Number(enabled), DISCLOSURE_VERSION);

    db.prepare(`
      INSERT INTO privacy_consent_history (
        user_id, purpose, provider, enabled, disclosure_version, data_categories
      ) VALUES (?, ?, ?, ?, ?, ?)
    `).run(
      userId,
      purpose,
      PROVIDER,
      Number(enabled),
      DISCLOSURE_VERSION,
      JSON.stringify(definition.dataCategories)
    );
  });
  update();

  return listConsents(db, userId);
}

module.exports = {
  DISCLOSURE_VERSION,
  PROVIDER,
  getConsent,
  listConsents,
  setConsent
};
