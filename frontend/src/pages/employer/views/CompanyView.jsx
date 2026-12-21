import { useState, useEffect, useRef } from "react";
import Row from "react-bootstrap/Row";
import Col from "react-bootstrap/Col";
import Card from "react-bootstrap/Card";
import Button from "react-bootstrap/Button";
import Form from "react-bootstrap/Form";
import Badge from "react-bootstrap/Badge";
import InputGroup from "react-bootstrap/InputGroup";
import Spinner from "react-bootstrap/Spinner";
import Alert from "react-bootstrap/Alert";
import { useToast } from "../../../context/ToastContext";
import { companyService } from "../../../services";
import { apiCompanyService } from "../../../services/api/apiCompanyService";
import { IS_API } from "../../../services/dataMode";
import { formatAuthHttpError } from "../../../services/authPolicy";
import {
  COMPANY_SIZE_API_OPTIONS,
  normalizeCompanySizeForApi,
  resolveCompanyMediaUrl
} from "../../../mappers/companyMapper";
import MatchaSelect from "../../../components/common/MatchaSelect";
import AvatarPickerButton from "../../../components/common/AvatarPickerButton";

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("Không thể đọc tệp ảnh trên trình duyệt."));
    reader.readAsDataURL(file);
  });
}

export default function CompanyView({ companyData, onCompanyUpdated }) {
  const { showToast } = useToast();

  const [name, setName] = useState(companyData?.name || "");
  const [industry, setIndustry] = useState(companyData?.industry || "");
  const [size, setSize] = useState(companyData?.size || "50-150");
  const [location, setLocation] = useState(companyData?.location || "");
  const [address, setAddress] = useState(companyData?.address || "");
  const [website, setWebsite] = useState(companyData?.website || "");
  const [email, setEmail] = useState(companyData?.email || "");
  const [phone, setPhone] = useState(companyData?.phone || "");
  const [taxCode, setTaxCode] = useState(companyData?.taxCode || "");
  const [about, setAbout] = useState(companyData?.about || "");

  const [logoUrl, setLogoUrl] = useState(resolveCompanyMediaUrl(companyData?.logoUrl || ""));
  const [coverImageUrl, setCoverImageUrl] = useState(
    resolveCompanyMediaUrl(companyData?.coverImageUrl || companyData?.coverImage || "")
  );
  const [logoMediaId, setLogoMediaId] = useState(companyData?.logoMediaId);
  const [coverMediaId, setCoverMediaId] = useState(companyData?.coverMediaId);
  const [logoUrlRaw, setLogoUrlRaw] = useState(companyData?.logoUrlRaw || "");
  const [coverImageUrlRaw, setCoverImageUrlRaw] = useState(companyData?.coverImageUrlRaw || "");

  const [perks, setPerks] = useState(Array.isArray(companyData?.perks) ? companyData.perks : []);

  const [newPerk, setNewPerk] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [errors, setErrors] = useState({});
  const [saveError, setSaveError] = useState("");
  const prevCompanyRef = useRef(null);

  useEffect(() => {
    if (!companyData) return;
    // Khi dữ liệu công ty được làm mới (vd. sau khi đổi logo/ảnh bìa), chỉ cập nhật
    // những trường người dùng chưa sửa — giữ nguyên các chỉnh sửa chưa bấm "Lưu thay đổi".
    const prev = prevCompanyRef.current;
    prevCompanyRef.current = companyData;
    const sameCompany = prev && prev.id === companyData.id;
    const sync = (setter, prevValue, nextValue) =>
      setter((current) => (sameCompany && current !== prevValue ? current : nextValue));
    sync(setName, prev?.name ?? "", companyData.name ?? "");
    sync(setIndustry, prev?.industry ?? "", companyData.industry ?? "");
    sync(setSize, prev?.size || "50-150", companyData.size || "50-150");
    sync(setLocation, prev?.location ?? "", companyData.location ?? "");
    sync(setAddress, prev?.address ?? "", companyData.address ?? "");
    sync(setWebsite, prev?.website ?? "", companyData.website ?? "");
    sync(setEmail, prev?.email ?? "", companyData.email ?? "");
    sync(setPhone, prev?.phone ?? "", companyData.phone ?? "");
    sync(setTaxCode, prev?.taxCode ?? "", companyData.taxCode ?? "");
    sync(setAbout, prev?.about ?? "", companyData.about ?? "");
    const nextPerks = Array.isArray(companyData.perks) ? companyData.perks : [];
    const prevPerksKey = JSON.stringify(Array.isArray(prev?.perks) ? prev.perks : []);
    setPerks((current) =>
      sameCompany && JSON.stringify(current) !== prevPerksKey ? current : nextPerks
    );
    setLogoUrl(resolveCompanyMediaUrl(companyData.logoUrl ?? ""));
    setCoverImageUrl(
      resolveCompanyMediaUrl(companyData.coverImageUrl ?? companyData.coverImage ?? "")
    );
    setLogoMediaId(companyData.logoMediaId);
    setCoverMediaId(companyData.coverMediaId);
    setLogoUrlRaw(companyData.logoUrlRaw ?? "");
    setCoverImageUrlRaw(companyData.coverImageUrlRaw ?? "");
    setSaveError("");
  }, [companyData]);

  const buildMediaUpdateBase = () => ({
    id: companyData?.id || "",
    name: (companyData?.name || name || "").trim(),
    shortName:
      companyData?.shortName ||
      (name || "").trim().split(/\s+/)[0] ||
      (name || "").trim().slice(0, 10),
    industry: (companyData?.industry ?? industry ?? "").trim(),
    size: companyData?.size || size || "50-150",
    location: (companyData?.location ?? location ?? "").trim(),
    address: (companyData?.address ?? address ?? "").trim(),
    website: (companyData?.website ?? website ?? "").trim(),
    email: (companyData?.email ?? email ?? "").trim().toLowerCase(),
    phone: (companyData?.phone ?? phone ?? "").trim(),
    taxCode: (companyData?.taxCode ?? taxCode ?? "").trim(),
    about: (companyData?.about ?? about ?? "").trim(),
    logoUrl,
    logoUrlRaw,
    ...(logoMediaId ? { logoMediaId } : {}),
    coverImageUrl,
    coverImageUrlRaw,
    ...(coverMediaId ? { coverMediaId } : {}),
    perks: Array.isArray(companyData?.perks) ? companyData.perks : perks,
    verified: Boolean(companyData?.verified)
  });

  const handleUploadLogo = async (file) => {
    if (!IS_API) {
      const dataUrl = await readFileAsDataUrl(file);
      setLogoUrl(dataUrl);
      setLogoMediaId(undefined);
      setLogoUrlRaw("");
      showToast("Đã chọn logo mới. Nhấn 'Lưu thay đổi' để lưu (chế độ demo).");
      return dataUrl;
    }

    const companyId = companyData?.id || "";
    const uploaded = await apiCompanyService.uploadCompanyMedia(
      companyId,
      file,
      "company_logo"
    );
    await companyService.updateCompany(companyId, {
      ...buildMediaUpdateBase(),
      logoMediaId: uploaded.id
    });
    const fresh = await companyService.getCompany(companyId);
    const nextLogo = resolveCompanyMediaUrl(fresh?.logoUrl || "");
    setLogoUrl(nextLogo);
    setLogoMediaId(fresh?.logoMediaId ?? uploaded.id);
    setLogoUrlRaw(fresh?.logoUrlRaw ?? "");
    if (fresh?.coverImageUrl !== undefined || fresh?.coverImage !== undefined) {
      const nextCover = resolveCompanyMediaUrl(fresh.coverImageUrl || fresh.coverImage || "");
      setCoverImageUrl(nextCover);
      setCoverMediaId(fresh.coverMediaId ?? (nextCover ? coverMediaId : undefined));
      setCoverImageUrlRaw(fresh.coverImageUrlRaw ?? "");
    }
    if (onCompanyUpdated && fresh) onCompanyUpdated(fresh);
    showToast("Đã lưu logo doanh nghiệp thành công!");
    return nextLogo;
  };

  const handleUploadCover = async (file) => {
    if (!IS_API) {
      const dataUrl = await readFileAsDataUrl(file);
      setCoverImageUrl(dataUrl);
      setCoverMediaId(undefined);
      setCoverImageUrlRaw("");
      showToast("Đã chọn ảnh bìa mới. Nhấn 'Lưu thay đổi' để lưu (chế độ demo).");
      return dataUrl;
    }

    const companyId = companyData?.id || "";
    const uploaded = await apiCompanyService.uploadCompanyMedia(
      companyId,
      file,
      "company_cover"
    );
    await companyService.updateCompany(companyId, {
      ...buildMediaUpdateBase(),
      coverMediaId: uploaded.id
    });
    const fresh = await companyService.getCompany(companyId);
    const nextCover = resolveCompanyMediaUrl(fresh?.coverImageUrl || fresh?.coverImage || "");
    setCoverImageUrl(nextCover);
    setCoverMediaId(fresh?.coverMediaId ?? uploaded.id);
    setCoverImageUrlRaw(fresh?.coverImageUrlRaw ?? "");
    if (fresh?.logoUrl !== undefined) {
      const nextLogo = resolveCompanyMediaUrl(fresh.logoUrl || "");
      setLogoUrl(nextLogo);
      setLogoMediaId(fresh.logoMediaId ?? (nextLogo ? logoMediaId : undefined));
      setLogoUrlRaw(fresh.logoUrlRaw ?? "");
    }
    if (onCompanyUpdated && fresh) onCompanyUpdated(fresh);
    showToast("Đã lưu ảnh bìa doanh nghiệp thành công!");
    return nextCover;
  };

  const handleAddPerk = (e) => {
    e.preventDefault();
    if (newPerk.trim() && !perks.includes(newPerk.trim())) {
      setPerks([...perks, newPerk.trim()]);
      setNewPerk("");
    }
  };

  const handleRemovePerk = (index) => {
    setPerks(perks.filter((_, i) => i !== index));
  };

  // Form Validation logic
  const validateForm = () => {
    const newErrors = {};

    if (!name.trim()) {
      newErrors.name = "Tên doanh nghiệp không được để trống";
    } else if (name.trim().length < 3) {
      newErrors.name = "Tên doanh nghiệp tối thiểu 3 ký tự";
    }

    if (!address.trim()) {
      newErrors.address = "Địa chỉ trụ sở không được để trống";
    }

    const cleanTax = taxCode.trim().replace(/\s/g, "");
    const taxRegex = /^(\d{10}|\d{13}|\d{10}-\d{3})$/;
    if (!cleanTax) {
      newErrors.taxCode = "Mã số thuế không được để trống";
    } else if (!taxRegex.test(cleanTax)) {
      newErrors.taxCode = "Mã số thuế phải gồm 10 hoặc 13 chữ số hợp lệ";
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!email.trim()) {
      newErrors.email = "Email liên hệ không được để trống";
    } else if (!emailRegex.test(email.trim())) {
      newErrors.email = "Định dạng email không hợp lệ";
    }

    if (phone.trim()) {
      const cleanPhone = phone.replace(/[\s\-.()]/g, "");
      if (!/^\d{8,12}$/.test(cleanPhone)) {
        newErrors.phone = "Số điện thoại phải từ 8 đến 12 số";
      }
    }

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleSave = async (e) => {
    if (e) e.preventDefault();

    if (!validateForm()) {
      showToast("Vui lòng kiểm tra lại các trường thông tin chưa hợp lệ", "danger");
      return;
    }

    setIsSaving(true);
    setSaveError("");
    const companyId = companyData?.id || "";
    const updated = {
      id: companyId,
      name: name.trim(),
      shortName: name.trim().split(/\s+/)[0] || name.trim().slice(0, 10),
      industry: industry.trim(),
      size,
      location: location.trim(),
      address: address.trim(),
      website: website.trim(),
      email: email.trim().toLowerCase(),
      phone: phone.trim(),
      taxCode: taxCode.trim(),
      about: about.trim(),
      logoUrl: logoUrl.trim(),
      logo: logoUrl.trim(),
      logoUrlRaw,
      ...(logoMediaId ? { logoMediaId } : {}),
      coverImageUrl: coverImageUrl.trim(),
      coverImage: coverImageUrl.trim(),
      coverImageUrlRaw,
      ...(coverMediaId ? { coverMediaId } : {}),
      perks,
      verified: Boolean(companyData?.verified)
    };

    try {
      const result = await companyService.updateCompany(companyId, updated);
      if (onCompanyUpdated) onCompanyUpdated(result || updated);
      showToast("Đã lưu thông tin hồ sơ doanh nghiệp thành công vào CSDL!");
    } catch (err) {
      const message = formatAuthHttpError(err) || "Không thể cập nhật hồ sơ doanh nghiệp.";
      setSaveError(message);
      showToast(message, "danger");
    } finally {
      setIsSaving(false);
    }
  };

  const resolvedLogoUrl = resolveCompanyMediaUrl(logoUrl);
  const resolvedCoverUrl = resolveCompanyMediaUrl(coverImageUrl);
  const hasCustomLogo = Boolean(resolvedLogoUrl);

  return (
    <div data-aos="fade-up">
      <div className="d-flex flex-wrap justify-content-between align-items-center mb-4 gap-2">
        <div>
          <h3 className="h5 fw-bold mb-0">Hồ sơ Doanh nghiệp (Employer Branding)</h3>
          <p className="text-muted small mb-0">Xây dựng hình ảnh tuyển dụng uy tín và thu hút nhân tài hàng đầu</p>
        </div>
        <Button
          variant="success"
          size="sm"
          className="fw-bold d-inline-flex align-items-center gap-1 shadow-sm px-3"
          disabled={isSaving}
          onClick={handleSave}
        >
          {isSaving ? (
            <>
              <Spinner animation="border" size="sm" />
              <span>Đang lưu vào CSDL...</span>
            </>
          ) : (
            <>
              <i className="bi bi-check2"></i>
              <span>Lưu thay đổi</span>
            </>
          )}
        </Button>
      </div>

      {saveError && (
        <Alert variant="danger" dismissible onClose={() => setSaveError("")} className="mb-3">
          {saveError}
        </Alert>
      )}

      <Row className="g-4">
        {/* Left: Edit Form */}
        <Col lg={7}>
          <Card className="matcha-card border-0 shadow-sm mb-4" style={{ overflow: "visible" }}>
            {/* Banner Cover with Avatar */}
            <div
              className="company-banner d-flex align-items-end justify-content-end p-3 position-relative"
              style={{
                minHeight: "150px",
                backgroundImage: resolvedCoverUrl ? `url(${resolvedCoverUrl})` : "linear-gradient(135deg, #10b981 0%, #047857 100%)",
                backgroundSize: "cover",
                backgroundPosition: "center",
                borderTopLeftRadius: "inherit",
                borderTopRightRadius: "inherit",
                borderBottom: "1px solid var(--border)"
              }}
            >
              <AvatarPickerButton
                id="company-cover-upload"
                className="mj-cover-picker"
                ariaLabel="Đổi ảnh bìa doanh nghiệp"
                inputLabel="Ảnh bìa doanh nghiệp"
                title="Nhấn để đổi ảnh bìa (khuyến nghị 1200×350 px; JPG, PNG hoặc WebP, tối đa 5 MB)"
                overlayText="Đổi ảnh bìa"
                disabled={isSaving}
                onUpload={handleUploadCover}
                onError={setSaveError}
              >
                <span className="visually-hidden">Ảnh bìa hiện tại</span>
              </AvatarPickerButton>
              <div className="position-absolute start-0 bottom-0 ms-4 translate-middle-y mj-logo-picker-wrap">
                <AvatarPickerButton
                  id="company-logo-upload"
                  imageUrl={hasCustomLogo ? resolvedLogoUrl : ""}
                  fallbackText={(name || "CP").slice(0, 2).toUpperCase()}
                  alt={name || "Logo doanh nghiệp"}
                  size={72}
                  className="mj-logo-picker shadow"
                  ariaLabel="Đổi logo doanh nghiệp"
                  inputLabel="Logo doanh nghiệp"
                  title="Nhấn để đổi logo (ảnh vuông, tối thiểu 200×200 px; JPG, PNG hoặc WebP, tối đa 5 MB)"
                  disabled={isSaving}
                  onUpload={handleUploadLogo}
                  onError={setSaveError}
                />
              </div>
            </div>

            <div className="p-4" style={{ paddingTop: "38px" }}>
              <Form onSubmit={handleSave}>
                <Row className="g-3">
                  <Col md={12}>
                    <Form.Label className="small fw-semibold">
                      Tên doanh nghiệp / Pháp nhân <span className="text-danger">*</span>
                    </Form.Label>
                    <Form.Control
                      type="text"
                      value={name}
                      isInvalid={Boolean(errors.name)}
                      onChange={(e) => {
                        setName(e.target.value);
                        if (errors.name) setErrors({ ...errors, name: null });
                      }}
                      placeholder="Ví dụ: Công ty Cổ phần FPT Digital"
                      required
                    />
                    <Form.Control.Feedback type="invalid">
                      {errors.name}
                    </Form.Control.Feedback>
                  </Col>

                  <Col md={6}>
                    <Form.Label className="small fw-semibold">Lĩnh vực hoạt động</Form.Label>
                    <Form.Control
                      type="text"
                      value={industry}
                      onChange={(e) => setIndustry(e.target.value)}
                      placeholder="Ví dụ: Công nghệ thông tin"
                    />
                  </Col>

                  <Col md={6}>
                    <MatchaSelect
                      id="company-size"
                      label="Quy mô nhân sự"
                      icon="bi-people"
                      size="sm"
                      inline
                      placeholder="Chọn quy mô nhân sự"
                      options={COMPANY_SIZE_API_OPTIONS}
                      value={normalizeCompanySizeForApi(size) || "50-150"}
                      onChange={setSize}
                    />
                  </Col>

                  <Col md={6}>
                    <Form.Label className="small fw-semibold">Thành phố chính</Form.Label>
                    <Form.Control
                      type="text"
                      value={location}
                      onChange={(e) => setLocation(e.target.value)}
                    />
                  </Col>

                  <Col md={6}>
                    <Form.Label className="small fw-semibold">
                      Mã số thuế doanh nghiệp <span className="text-danger">*</span>
                    </Form.Label>
                    <Form.Control
                      type="text"
                      value={taxCode}
                      isInvalid={Boolean(errors.taxCode)}
                      onChange={(e) => {
                        setTaxCode(e.target.value);
                        if (errors.taxCode) setErrors({ ...errors, taxCode: null });
                      }}
                      placeholder="10 hoặc 13 chữ số"
                    />
                    <Form.Control.Feedback type="invalid">
                      {errors.taxCode}
                    </Form.Control.Feedback>
                  </Col>

                  <Col md={12}>
                    <Form.Label className="small fw-semibold">
                      Địa chỉ trụ sở cụ thể <span className="text-danger">*</span>
                    </Form.Label>
                    <Form.Control
                      type="text"
                      value={address}
                      isInvalid={Boolean(errors.address)}
                      onChange={(e) => {
                        setAddress(e.target.value);
                        if (errors.address) setErrors({ ...errors, address: null });
                      }}
                      placeholder="Số nhà, tên đường, phường/xã, quận/huyện..."
                    />
                    <Form.Control.Feedback type="invalid">
                      {errors.address}
                    </Form.Control.Feedback>
                  </Col>

                  <Col md={4}>
                    <Form.Label className="small fw-semibold">Website</Form.Label>
                    <Form.Control
                      type="text"
                      value={website}
                      onChange={(e) => setWebsite(e.target.value)}
                      placeholder="https://company.com"
                    />
                  </Col>

                  <Col md={4}>
                    <Form.Label className="small fw-semibold">
                      Email tuyển dụng <span className="text-danger">*</span>
                    </Form.Label>
                    <Form.Control
                      type="email"
                      value={email}
                      isInvalid={Boolean(errors.email)}
                      onChange={(e) => {
                        setEmail(e.target.value);
                        if (errors.email) setErrors({ ...errors, email: null });
                      }}
                      placeholder="hr@company.com"
                    />
                    <Form.Control.Feedback type="invalid">
                      {errors.email}
                    </Form.Control.Feedback>
                  </Col>

                  <Col md={4}>
                    <Form.Label className="small fw-semibold">Hotline HR</Form.Label>
                    <Form.Control
                      type="text"
                      value={phone}
                      isInvalid={Boolean(errors.phone)}
                      onChange={(e) => {
                        setPhone(e.target.value);
                        if (errors.phone) setErrors({ ...errors, phone: null });
                      }}
                      placeholder="028 1234 5678"
                    />
                    <Form.Control.Feedback type="invalid">
                      {errors.phone}
                    </Form.Control.Feedback>
                  </Col>

                  <Col md={12}>
                    <Form.Label className="small fw-semibold">
                      Giới thiệu tổng quan về công ty & văn hóa
                    </Form.Label>
                    <Form.Control
                      as="textarea"
                      rows={3}
                      value={about}
                      onChange={(e) => setAbout(e.target.value)}
                      placeholder="Mô tả tầm nhìn sứ mệnh, môi trường làm việc..."
                    />
                  </Col>
                </Row>
              </Form>
            </div>
          </Card>
        </Col>

        {/* Right: Company Perks & Live Preview card */}
        <Col lg={5}>
          {/* Perks Management */}
          <Card className="matcha-card p-4 border-0 shadow-sm mb-4">
            <h4 className="h6 fw-bold mb-3">Chế độ đãi ngộ & Phúc lợi nổi bật ({perks.length})</h4>
            <div className="d-flex flex-column gap-2 mb-3">
              {perks.map((p, idx) => (
                <div
                  key={idx}
                  className="p-2 px-3 rounded bg-surface-2 border d-flex justify-content-between align-items-center small"
                >
                  <span>
                    <i className="bi bi-check-circle-fill text-success me-2"></i>
                    {p}
                  </span>
                  <button
                    type="button"
                    className="btn btn-link text-danger p-0 border-0"
                    title="Xóa phúc lợi này"
                    onClick={() => handleRemovePerk(idx)}
                  >
                    <i className="bi bi-x"></i>
                  </button>
                </div>
              ))}
            </div>

            <Form onSubmit={handleAddPerk}>
              <InputGroup size="sm">
                <Form.Control
                  placeholder="Thêm phúc lợi mới (ví dụ: Bảo hiểm sức khỏe...)"
                  value={newPerk}
                  onChange={(e) => setNewPerk(e.target.value)}
                />
                <Button variant="success" type="submit">
                  Thêm
                </Button>
              </InputGroup>
            </Form>
          </Card>

          {/* Mini Live Preview Badge */}
          <Card className="matcha-card p-3 border-0 shadow-sm">
            <h4 className="h6 fw-bold mb-2 small text-muted">Hiển thị trực tiếp trên trang Việc làm</h4>
            <div className="d-flex align-items-center gap-3 p-3 rounded bg-surface border">
              <div
                className="rounded-3 d-flex align-items-center justify-content-center fw-bold shadow-sm overflow-hidden flex-shrink-0"
                style={{ width: "48px", height: "48px", backgroundColor: "var(--primary)", color: "var(--on-primary)" }}
              >
                {hasCustomLogo ? (
                  <img src={resolvedLogoUrl} alt={name} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
                ) : (
                  (name || "CP").slice(0, 2).toUpperCase()
                )}
              </div>
              <div className="overflow-hidden">
                <div className="fw-bold text-truncate">{name}</div>
                <div className="small text-muted text-truncate">
                  {industry} · {location}
                </div>
                {companyData?.verified ? (
                  <Badge bg="success" className="bg-opacity-10 text-success border mt-1">
                    <i className="bi bi-patch-check-fill me-1"></i>Doanh nghiệp đã xác minh
                  </Badge>
                ) : (
                  <Badge bg="secondary" className="bg-opacity-10 text-secondary border mt-1">
                    Chưa xác minh
                  </Badge>
                )}
              </div>
            </div>
          </Card>
        </Col>
      </Row>

    </div>
  );
}
