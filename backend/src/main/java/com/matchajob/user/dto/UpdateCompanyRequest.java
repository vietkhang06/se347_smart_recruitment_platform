package com.matchajob.user.dto;

import com.fasterxml.jackson.annotation.JsonAlias;
import com.fasterxml.jackson.annotation.JsonIgnore;
import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonProperty;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.Size;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.ToString;

import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;

@Getter
@ToString
@Builder
@NoArgsConstructor
@AllArgsConstructor
@JsonIgnoreProperties(ignoreUnknown = true)
public class UpdateCompanyRequest {

    @Size(max = 255, message = "Company name must not exceed 255 characters")
    private String name;

    @JsonProperty("short_name")
    @JsonAlias("shortName")
    @Size(max = 50, message = "Short name must not exceed 50 characters")
    private String shortName;

    @JsonProperty("tax_code")
    @JsonAlias("taxCode")
    @Size(max = 30, message = "Tax code must not exceed 30 characters")
    private String taxCode;

    @Size(max = 100, message = "Industry must not exceed 100 characters")
    private String industry;

    @Size(max = 50, message = "Size must not exceed 50 characters")
    private String size;

    @Size(max = 255, message = "Location must not exceed 255 characters")
    private String location;

    @Size(max = 1000, message = "Address must not exceed 1000 characters")
    private String address;

    @Size(max = 500, message = "Website URL must not exceed 500 characters")
    private String website;

    @Email(message = "Email must be a valid email address")
    @Size(max = 255, message = "Email must not exceed 255 characters")
    private String email;

    @Size(max = 20, message = "Phone must not exceed 20 characters")
    private String phone;

    @Size(max = 5000, message = "Description must not exceed 5000 characters")
    private String about;

    @JsonProperty("description")
    private String description;

    @JsonProperty("logo_url")
    @JsonAlias("logoUrl")
    @Size(max = 500, message = "Logo URL must not exceed 500 characters")
    private String logoUrl;

    @JsonProperty("cover_image_url")
    @JsonAlias("coverImageUrl")
    @Size(max = 500, message = "Cover image URL must not exceed 500 characters")
    private String coverImageUrl;

    @JsonProperty("logo_media_id")
    @JsonAlias("logoMediaId")
    private UUID logoMediaId;

    @JsonProperty("cover_media_id")
    @JsonAlias("coverMediaId")
    private UUID coverMediaId;

    private List<String> perks;

    @JsonIgnore
    @Builder.Default
    private final Set<String> presentFields = new HashSet<>();

    public void setName(String name) {
        this.name = name;
        this.presentFields.add("name");
    }

    @JsonProperty("short_name")
    @JsonAlias("shortName")
    public void setShortName(String shortName) {
        this.shortName = shortName;
        this.presentFields.add("short_name");
    }

    @JsonProperty("tax_code")
    @JsonAlias("taxCode")
    public void setTaxCode(String taxCode) {
        this.taxCode = taxCode;
        this.presentFields.add("tax_code");
    }

    public void setIndustry(String industry) {
        this.industry = industry;
        this.presentFields.add("industry");
    }

    public void setSize(String size) {
        this.size = size;
        this.presentFields.add("size");
    }

    public void setLocation(String location) {
        this.location = location;
        this.presentFields.add("location");
    }

    public void setAddress(String address) {
        this.address = address;
        this.presentFields.add("address");
    }

    public void setWebsite(String website) {
        this.website = website;
        this.presentFields.add("website");
    }

    public void setEmail(String email) {
        this.email = email;
        this.presentFields.add("email");
    }

    public void setPhone(String phone) {
        this.phone = phone;
        this.presentFields.add("phone");
    }

    public void setAbout(String about) {
        this.about = about;
        this.presentFields.add("about");
    }

    @JsonProperty("description")
    public void setDescription(String description) {
        this.description = description;
        this.presentFields.add("description");
    }

    @JsonProperty("logo_url")
    @JsonAlias("logoUrl")
    public void setLogoUrl(String logoUrl) {
        this.logoUrl = logoUrl;
        this.presentFields.add("logo_url");
    }

    @JsonProperty("cover_image_url")
    @JsonAlias("coverImageUrl")
    public void setCoverImageUrl(String coverImageUrl) {
        this.coverImageUrl = coverImageUrl;
        this.presentFields.add("cover_image_url");
    }

    @JsonProperty("logo_media_id")
    @JsonAlias("logoMediaId")
    public void setLogoMediaId(UUID logoMediaId) {
        this.logoMediaId = logoMediaId;
        this.presentFields.add("logo_media_id");
    }

    @JsonProperty("cover_media_id")
    @JsonAlias("coverMediaId")
    public void setCoverMediaId(UUID coverMediaId) {
        this.coverMediaId = coverMediaId;
        this.presentFields.add("cover_media_id");
    }

    public void setPerks(List<String> perks) {
        this.perks = perks;
        this.presentFields.add("perks");
    }

    @JsonIgnore
    public boolean hasField(String field) {
        return presentFields.contains(field);
    }

    public String resolveAbout() {
        if (about != null && !about.isBlank()) {
            return about.trim();
        }
        if (description != null && !description.isBlank()) {
            return description.trim();
        }
        return null;
    }
}
