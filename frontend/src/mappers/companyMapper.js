import { createDefaultCompany } from "../models/CompanyViewModel";
import { COMPANY_SIZE_OPTIONS } from "../services/authValidation";
import { resolveBackendAvatarUrl } from "../services/candidateAvatarApi";

const isImagePathOrUrl = (val) =>
  /^(https?:\/\/|\/|data:image\/)/i.test(String(val || "").trim());

const BACKEND_MEDIA_PATH_RE = /^\/(?:api\/)?v1\/media(?:\/|$)/i;

function getApiBaseUrl() {
  return String(import.meta.env.VITE_API_BASE_URL || "http://localhost:8080/api")
    .trim()
    .replace(/\/+$/, "");
}

export function isBackendMediaUrl(val) {
  const raw = String(val || "").trim();
  if (!raw) return false;
  if (BACKEND_MEDIA_PATH_RE.test(raw)) return true;

  if (/^https?:\/\//i.test(raw)) {
    try {
      const parsed = new URL(raw);
      if (BACKEND_MEDIA_PATH_RE.test(parsed.pathname)) {
        return true;
      }
      const apiBase = getApiBaseUrl();
      if (apiBase) {
        const normalizedRaw = raw.toLowerCase();
        const normalizedBase = apiBase.toLowerCase();
        if (
          normalizedRaw === normalizedBase ||
          normalizedRaw.startsWith(`${normalizedBase}/`) ||
          normalizedRaw.startsWith(`${normalizedBase}?`)
        ) {
          return true;
        }
      }
    } catch {
      return false;
    }
  }

  return false;
}

const isExternalOrDataImageUrl = (val) => {
  const raw = String(val || "").trim();
  if (!raw) return false;
  if (/^data:image\//i.test(raw)) return true;
  if (/^https?:\/\//i.test(raw) && !isBackendMediaUrl(raw)) return true;
  return false;
};

function applyCompanyMediaField(payload, { mediaId, url, rawUrl, mediaIdKey, urlKey }) {
  const normalizedMediaId = typeof mediaId === "string" ? mediaId.trim() : mediaId;

  if (typeof normalizedMediaId === "string" && normalizedMediaId.length > 0) {
    payload[mediaIdKey] = normalizedMediaId;
    return;
  }

  if (normalizedMediaId === null) {
    payload[mediaIdKey] = null;
    payload[urlKey] = null;
    return;
  }

  const candidateUrl = String(url || rawUrl || "").trim();
  if (isBackendMediaUrl(candidateUrl)) {
    return;
  }

  if (isExternalOrDataImageUrl(candidateUrl)) {
    payload[urlKey] = candidateUrl;
    return;
  }

  if (!candidateUrl || !isImagePathOrUrl(candidateUrl)) {
    payload[urlKey] = null;
  }
}

export function resolveCompanyMediaUrl(val) {
  const raw = String(val || "").trim();
  if (!raw) return "";
  const resolved = resolveBackendAvatarUrl(raw);
  if (resolved) return resolved;
  if (/^\/(?:api\/)?v1\/media\//i.test(raw)) return "";
  if (raw.startsWith("/")) return raw;
  return "";
}

export const COMPANY_SIZE_API_OPTIONS = COMPANY_SIZE_OPTIONS;

const VALID_COMPANY_SIZE_CODES = new Set(COMPANY_SIZE_API_OPTIONS.map((opt) => opt.value));

const REGISTER_SIZE_TO_API_MAP = {
  "Dưới 10 nhân viên": "1-49",
  "10–50 nhân viên": "1-49",
  "10-50 nhân viên": "1-49",
  "51–200 nhân viên": "50-150",
  "51-200 nhân viên": "50-150",
  "201–500 nhân viên": "150-500",
  "201-500 nhân viên": "150-500",
  "Trên 500 nhân viên": "500-1000"
};

/**
 * Chuẩn hóa quy mô nhân sự về đúng enum Backend (`1-49`, `50-150`, `150-500`, `500-1000`, `1000+`).
 */
export function normalizeCompanySizeForApi(rawSize) {
  const cleaned = String(rawSize || "").trim();
  if (!cleaned) return "";
  if (VALID_COMPANY_SIZE_CODES.has(cleaned)) return cleaned;
  if (REGISTER_SIZE_TO_API_MAP[cleaned]) return REGISTER_SIZE_TO_API_MAP[cleaned];
  if (/1000\+|trên\s*1[.,]?000/i.test(cleaned)) return "1000+";
  if (/500\s*[-–]\s*1[.,]?000|trên\s*500/i.test(cleaned)) return "500-1000";
  if (/(150|200|201)\s*[-–]\s*500/i.test(cleaned)) return "150-500";
  if (/(50|51)\s*[-–]\s*(150|200)/i.test(cleaned)) return "50-150";
  if (/dưới\s*(10|50)|1\s*[-–]\s*49|10\s*[-–]\s*50/i.test(cleaned)) return "1-49";
  return "";
}

export function getCompanySizeLabel(rawSize) {
  const code = normalizeCompanySizeForApi(rawSize);
  const found = COMPANY_SIZE_API_OPTIONS.find((opt) => opt.value === code);
  return found ? found.label : String(rawSize || "").trim();
}

/**
 * Trích xuất 2 ký tự viết tắt từ tên công ty
 */
export function getCompanyInitials(name = "") {
  if (!name) return "MJ";
  const words = name.trim().split(/\s+/);
  if (words.length >= 2) {
    return (words[0][0] + words[1][0]).toUpperCase();
  }
  return name.slice(0, 2).toUpperCase();
}

/**
 * Chuyển đổi từ Backend Company DTO (CompanyResponse) hoặc mock object sang CompanyViewModel
 */
export function toCompanyViewModel(dto) {
  if (!dto) return createDefaultCompany();

  const name = dto.name || "";
  const shortName = dto.short_name || dto.shortName || name;
  const logoUrlRaw = String(
    dto.logo_url ||
      dto.logoUrlRaw ||
      dto.logoUrl ||
      (isImagePathOrUrl(dto.logo) ? dto.logo : "") ||
      ""
  ).trim();
  const resolvedLogoUrl = resolveCompanyMediaUrl(logoUrlRaw);
  const logo = resolvedLogoUrl || getCompanyInitials(shortName || name);

  let perks = [];
  if (Array.isArray(dto.perks)) {
    perks = dto.perks.filter((item) => typeof item === "string" && item.trim().length > 0);
  } else if (typeof dto.perks === "string" && dto.perks.trim()) {
    try {
      const parsed = JSON.parse(dto.perks);
      perks = Array.isArray(parsed) ? parsed : [dto.perks];
    } catch {
      perks = dto.perks.split(",").map((p) => p.trim()).filter(Boolean);
    }
  }

  const coverImageUrlRaw = String(
    dto.cover_image_url ||
      dto.coverImageUrlRaw ||
      dto.coverImageUrl ||
      dto.coverImage ||
      ""
  ).trim();
  const cover = resolveCompanyMediaUrl(coverImageUrlRaw);

  const rawLogoMediaId = dto.logo_media_id ?? dto.logoMediaId;
  const logoMediaId =
    typeof rawLogoMediaId === "string" && rawLogoMediaId.trim()
      ? rawLogoMediaId.trim()
      : undefined;

  const rawCoverMediaId = dto.cover_media_id ?? dto.coverMediaId;
  const coverMediaId =
    typeof rawCoverMediaId === "string" && rawCoverMediaId.trim()
      ? rawCoverMediaId.trim()
      : undefined;

  const verified = Boolean(
    dto.is_verified ?? dto.isVerified ?? dto.verified ?? (dto.status === "approved")
  );

  return {
    id: String(dto.id || ""),
    name,
    shortName,
    logo,
    logoUrl: resolvedLogoUrl,
    logoUrlRaw,
    logoMediaId,
    coverImage: cover,
    coverImageUrl: cover,
    coverImageUrlRaw,
    coverMediaId,
    industry: dto.industry || "",
    size: dto.size || "50-150",
    location: dto.location || "",
    address: dto.address || "",
    website: dto.website || "",
    email: dto.email || "",
    phone: dto.phone || "",
    taxCode: dto.tax_code || dto.taxCode || "",
    established: String(dto.established || ""),
    verified,
    about: dto.about || dto.description || "",
    perks
  };
}

/**
 * Chuyển đổi từ CompanyViewModel sang payload cập nhật (PUT /api/v1/companies/{id})
 * Khớp 1-1 với Backend UpdateCompanyRequest (@JsonProperty snake_case).
 */
export function toCompanyUpdateRequest(vm, { includeMedia = true } = {}) {
  const logoUrlCandidate = String(
    vm.logoUrl || vm.logo_url || (isImagePathOrUrl(vm.logo) ? vm.logo : "") || ""
  ).trim();
  const coverUrlCandidate = String(
    vm.coverImageUrl || vm.cover_image_url || vm.coverImage || ""
  ).trim();
  const aboutText = String(vm.about ?? vm.description ?? "").trim();
  const logoMediaId = vm.logoMediaId !== undefined ? vm.logoMediaId : vm.logo_media_id;
  const coverMediaId = vm.coverMediaId !== undefined ? vm.coverMediaId : vm.cover_media_id;

  const payload = {
    name: String(vm.name || "").trim(),
    short_name: String(vm.shortName || "").trim() || null,
    tax_code: String(vm.taxCode || "").trim() || null,
    industry: String(vm.industry || "").trim() || null,
    size: normalizeCompanySizeForApi(vm.size) || null,
    location: String(vm.location || "").trim() || null,
    address: String(vm.address || "").trim() || null,
    website: String(vm.website || "").trim() || null,
    email: String(vm.email || "").trim().toLowerCase() || null,
    phone: String(vm.phone || "").trim() || null,
    about: aboutText || null,
    description: aboutText || null,
    perks: Array.isArray(vm.perks)
      ? vm.perks.map((p) => String(p || "").trim()).filter(Boolean)
      : []
  };

  // Lưu form ở chế độ API không gửi trường ảnh: logo/ảnh bìa chỉ đổi qua PATCH riêng,
  // nên PUT giữ nguyên ảnh hiện có thay vì ghi đè bằng media ID có thể đã cũ.
  if (!includeMedia) return payload;

  applyCompanyMediaField(payload, {
    mediaId: logoMediaId,
    url: logoUrlCandidate,
    rawUrl: vm.logoUrlRaw,
    mediaIdKey: "logo_media_id",
    urlKey: "logo_url"
  });

  applyCompanyMediaField(payload, {
    mediaId: coverMediaId,
    url: coverUrlCandidate,
    rawUrl: vm.coverImageUrlRaw,
    mediaIdKey: "cover_media_id",
    urlKey: "cover_image_url"
  });

  return payload;
}
