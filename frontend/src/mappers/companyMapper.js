import { createDefaultCompany } from "../models/CompanyViewModel";
import { COMPANY_SIZE_OPTIONS } from "../services/authValidation";

const isImagePathOrUrl = (val) =>
  /^(https?:\/\/|\/|data:image\/)/i.test(String(val || "").trim());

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
  const rawLogoUrl = dto.logo_url || dto.logoUrl || (isImagePathOrUrl(dto.logo) ? dto.logo : "");
  const logo = rawLogoUrl || getCompanyInitials(shortName || name);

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

  const cover =
    dto.cover_image_url ||
    dto.coverImageUrl ||
    dto.coverImage ||
    "";

  const verified = Boolean(
    dto.is_verified ?? dto.isVerified ?? dto.verified ?? (dto.status === "approved")
  );

  return {
    id: String(dto.id || ""),
    name,
    shortName,
    logo,
    logoUrl: rawLogoUrl,
    coverImage: cover,
    coverImageUrl: cover,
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
export function toCompanyUpdateRequest(vm) {
  const rawLogo = String(vm.logoUrl || vm.logo || "").trim();
  const rawCover = String(vm.coverImageUrl || vm.coverImage || "").trim();
  const aboutText = String(vm.about ?? vm.description ?? "").trim();

  return {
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
    logo_url: isImagePathOrUrl(rawLogo) ? rawLogo : null,
    cover_image_url: isImagePathOrUrl(rawCover) ? rawCover : null,
    perks: Array.isArray(vm.perks)
      ? vm.perks.map((p) => String(p || "").trim()).filter(Boolean)
      : []
  };
}
