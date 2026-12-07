/**
 * Cliente mínimo para la API de envíos de HubSpot (Forms API v3).
 * https://api.hsforms.com/submissions/v3/integration/submit/{portalId}/{formGuid}
 *
 * Los IDs son públicos (PUBLIC_*): el endpoint de envíos de HubSpot no requiere token.
 */

export type HubspotFormKind = "clients" | "talent" | "trend" | "newsletter";

const portalId = import.meta.env.PUBLIC_HUBSPOT_PORTAL_ID;

/** ID del tipo de suscripción de marketing en HubSpot (necesario para registrar consentimiento de comunicaciones). */
const marketingSubscriptionId = import.meta.env.PUBLIC_HUBSPOT_SUBSCRIPTION_TYPE_ID;

const formGuids: Record<HubspotFormKind, string | undefined> = {
  clients: import.meta.env.PUBLIC_HUBSPOT_FORM_CLIENTS,
  talent: import.meta.env.PUBLIC_HUBSPOT_FORM_TALENT,
  trend: import.meta.env.PUBLIC_HUBSPOT_FORM_TREND,
  newsletter: import.meta.env.PUBLIC_HUBSPOT_FORM_NEWSLETTER,
};

export function isHubspotConfigured(kind: HubspotFormKind) {
  return Boolean(portalId && formGuids[kind]);
}

interface SubmitOptions {
  /** Texto de consentimiento mostrado al usuario (RGPD). Si se pasa, se envía como aceptado. */
  consentText?: string;
  /** Texto del checkbox de comunicaciones de marketing. Requiere PUBLIC_HUBSPOT_SUBSCRIPTION_TYPE_ID. */
  marketingText?: string;
}

/** Devuelve true si HubSpot aceptó el envío. `fields` usa los nombres internos de HubSpot. */
export async function submitToHubspot(
  kind: HubspotFormKind,
  fields: Record<string, string>,
  options: SubmitOptions = {},
): Promise<boolean> {
  const guid = formGuids[kind];
  if (!portalId || !guid) return false;

  const payload: Record<string, unknown> = {
    fields: Object.entries(fields)
      .filter(([, value]) => value.trim() !== "")
      .map(([name, value]) => ({ name, value: value.trim().slice(0, 2000) })),
    context: {
      pageUri: window.location.href,
      pageName: document.title,
    },
  };

  if (options.consentText) {
    payload.legalConsentOptions = {
      consent: {
        consentToProcess: true,
        text: options.consentText,
        ...(options.marketingText && marketingSubscriptionId
          ? {
              communications: [
                {
                  value: true,
                  subscriptionTypeId: Number(marketingSubscriptionId),
                  text: options.marketingText,
                },
              ],
            }
          : {}),
      },
    };
  }

  try {
    const response = await fetch(
      `https://api.hsforms.com/submissions/v3/integration/submit/${portalId}/${guid}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      },
    );
    return response.ok;
  } catch {
    return false;
  }
}
