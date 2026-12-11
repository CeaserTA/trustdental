import { useState, type Dispatch, type SetStateAction } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { websiteAdminApi, websitePageLabels, type HeroContent, type WebsiteMedia, type WebsiteSettings } from "@/api/website-admin";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { CheckField, IconField, MediaField, ParagraphField, SaveBar, TextField, websiteLabel } from "./website-fields";

type Update<T> = Dispatch<SetStateAction<T>>;
const days = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

function ClinicFields({ value, set, media }: { value: WebsiteSettings["clinic"]; set: Update<WebsiteSettings["clinic"]>; media: WebsiteMedia[] }) {
  const fields = [
    ["tagline", "Tagline", "text"], ["whatsapp", "WhatsApp", "tel"],
    ["email", "Email", "email"], ["address_note", "Address note", "text"],
  ] as const;
  return <>
    <p className="text-body-md text-text-secondary">
      Manage the clinic name, phone number, address and opening hours in <Link className="text-primary underline" to="/settings">Clinic settings</Link>.
    </p>
    <div className="grid gap-md md:grid-cols-2">
      {fields.map(([key, label, type]) => <TextField key={key} label={label} type={type}
        value={value[key]} onChange={text => set(previous => ({ ...previous, [key]: text }))} />)}
    </div>
    <fieldset className="grid gap-md md:grid-cols-2">
      <legend className="mb-sm font-title text-card-title">Map location</legend>
      {(["latitude", "longitude"] as const).map((key, index) => <label className={websiteLabel} key={key}>
        {index ? "Longitude" : "Latitude"}
        <Input type="number" step="any" min={index ? -180 : -90} max={index ? 180 : 90} value={value.map[key] ?? ""}
          onChange={event => set(previous => ({ ...previous, map: { ...previous.map, [key]: event.target.value === "" ? null : Number(event.target.value) } }))} />
      </label>)}
      <TextField label="Google Maps directions link" type="url" max={500} value={value.map.directions_url}
        onChange={directions_url => set(previous => ({ ...previous, map: { ...previous.map, directions_url } }))} />
    </fieldset>
    <fieldset className="grid gap-sm">
      <legend className="mb-sm font-title text-card-title">Social links</legend>
      {value.social_links.map((item, index) => {
        const update = (key: "label" | "url", text: string) => set(previous => ({
          ...previous, social_links: previous.social_links.map((link, i) => i === index ? { ...link, [key]: text } : link),
        }));
        return <div key={index} className="flex flex-wrap items-end gap-sm">
          <TextField label={`Link ${index + 1} label`} required value={item.label} onChange={text => update("label", text)} />
          <TextField label={`Link ${index + 1} URL`} type="url" required max={500} value={item.url} onChange={text => update("url", text)} />
          <Button variant="secondary" aria-label={`Remove social link ${index + 1}`}
            onClick={() => set(previous => ({ ...previous, social_links: previous.social_links.filter((_, i) => i !== index) }))}>Remove</Button>
        </div>;
      })}
      <div><Button variant="secondary" disabled={value.social_links.length >= 10}
        onClick={() => set(previous => ({ ...previous, social_links: [...previous.social_links, { label: "", url: "" }] }))}>Add social link</Button></div>
    </fieldset>
    <div className="grid gap-md md:grid-cols-3">
      {([["logo_media_id", "Clinic logo"], ["favicon_media_id", "Favicon"], ["reception_media_id", "Reception photo"]] as const).map(([key, label]) =>
        <MediaField key={key} label={label} selected={value[key]} options={media} onChange={id => set(previous => ({ ...previous, [key]: id }))} />)}
    </div>
  </>;
}

function HoursFields({ value, set }: { value: WebsiteSettings["hours"]; set: Update<WebsiteSettings["hours"]> }) {
  const [date, setDate] = useState("");
  return <>
    <fieldset className="grid gap-sm">
      <legend className="mb-sm font-title text-card-title">Weekly hours</legend>
      {value.weekly.map(row => {
        const update = (changes: Partial<typeof row>) => set(previous => ({
          ...previous, weekly: previous.weekly.map(day => day.day === row.day ? { ...day, ...changes } : day),
        }));
        return <div key={row.day} className="grid items-end gap-sm rounded border border-border p-sm sm:grid-cols-4">
          <span className="pb-sm font-body text-body-semibold">{days[row.day]}</span>
          <CheckField label="Closed" checked={row.closed} onChange={closed => update({ closed })} />
          <label className={websiteLabel}>{days[row.day]} opens
            <Input type="time" required disabled={row.closed} value={row.opens} onChange={event => update({ opens: event.target.value })} />
          </label>
          <label className={websiteLabel}>{days[row.day]} closes
            <Input type="time" required disabled={row.closed} value={row.closes} onChange={event => update({ closes: event.target.value })} />
          </label>
        </div>;
      })}
    </fieldset>
    <fieldset className="grid gap-sm">
      <legend className="mb-sm font-title text-card-title">Closed dates</legend>
      <ul className="grid gap-xs">{value.closed_dates.map(day => <li key={day} className="flex items-center gap-md text-body-md">
        <time dateTime={day}>{day}</time><Button size="sm" variant="secondary" aria-label={`Remove closure ${day}`}
          onClick={() => set(previous => ({ ...previous, closed_dates: previous.closed_dates.filter(item => item !== day) }))}>Remove</Button>
      </li>)}</ul>
      <div className="flex flex-wrap items-end gap-sm">
        <TextField label="Date to close" type="date" value={date} onChange={setDate} />
        <Button variant="secondary" disabled={!date || value.closed_dates.includes(date)} onClick={() => {
          set(previous => ({ ...previous, closed_dates: [...previous.closed_dates, date].sort() })); setDate("");
        }}>Add closed date</Button>
      </div>
    </fieldset>
  </>;
}

function HeroFields({ value, set, media }: { value: HeroContent; set: Update<HeroContent>; media: WebsiteMedia[] }) {
  return <>
    <TextField label="Headline" value={value.headline} onChange={headline => set(previous => ({ ...previous, headline }))} />
    <ParagraphField label="Introduction" value={value.intro} onChange={intro => set(previous => ({ ...previous, intro }))} />
    <MediaField label="Hero photo" selected={value.image_media_id} options={media}
      onChange={image_media_id => set(previous => ({ ...previous, image_media_id }))} />
    <fieldset className="grid gap-sm">
      <legend className="font-title text-card-title">Emergency strip</legend>
      <CheckField label="Show emergency strip" checked={value.emergency.enabled}
        onChange={enabled => set(previous => ({ ...previous, emergency: { ...previous.emergency, enabled } }))} />
      <TextField label="Emergency text" value={value.emergency.text}
        onChange={text => set(previous => ({ ...previous, emergency: { ...previous.emergency, text } }))} />
    </fieldset>
    <fieldset className="grid gap-sm">
      <legend className="mb-sm font-title text-card-title">Highlights</legend>
      {value.highlights.map((row, index) => {
        const update = (changes: Partial<typeof row>) => set(previous => ({
          ...previous, highlights: previous.highlights.map((item, i) => i === index ? { ...item, ...changes } : item),
        }));
        return <div key={index} className="grid items-end gap-sm md:grid-cols-[2fr_1fr_1fr]">
          <TextField label={`Highlight ${index + 1}`} value={row.label} onChange={label => update({ label })} />
          <IconField value={row.icon} onChange={icon => update({ icon })} />
          <CheckField label="Show highlight" checked={row.enabled} onChange={enabled => update({ enabled })} />
        </div>;
      })}
    </fieldset>
    <fieldset className="grid gap-sm">
      <legend className="mb-sm font-title text-card-title">How booking works</legend>
      {value.booking_steps.map((row, index) => {
        const update = (changes: Partial<typeof row>) => set(previous => ({
          ...previous, booking_steps: previous.booking_steps.map((item, i) => i === index ? { ...item, ...changes } : item),
        }));
        return <div key={index} className="grid gap-sm md:grid-cols-2">
          <TextField label={`Step ${index + 1} title`} value={row.title} onChange={title => update({ title })} />
          <ParagraphField label={`Step ${index + 1} description`} value={row.description} onChange={description => update({ description })} />
        </div>;
      })}
    </fieldset>
    <ParagraphField label="Insurance introduction" value={value.insurance_intro} onChange={insurance_intro => set(previous => ({ ...previous, insurance_intro }))} />
    <TextField label="Call-to-action heading" value={value.cta.heading}
      onChange={heading => set(previous => ({ ...previous, cta: { ...previous.cta, heading } }))} />
    <ParagraphField label="Call-to-action text" value={value.cta.body} onChange={body => set(previous => ({ ...previous, cta: { ...previous.cta, body } }))} />
  </>;
}

function PrivacyFields({ value, set }: { value: WebsiteSettings["privacy"]; set: Update<WebsiteSettings["privacy"]> }) {
  return <>
    <p className="text-body-md text-text-secondary">Published version {value.version}</p>
    {value.body.map((block, index) => {
      const update = (changes: Partial<typeof block>) => set(previous => ({
        ...previous, body: previous.body.map((item, i) => i === index ? { ...item, ...changes } : item),
      }));
      return <fieldset key={index} className="grid gap-sm rounded border border-border p-md">
        <legend className="px-xs font-title text-card-title">Notice section {index + 1}</legend>
        <TextField label="Heading" value={block.heading} onChange={heading => update({ heading })} />
        <ParagraphField label="Paragraph" required value={block.text} onChange={text => update({ text })} />
        <div><Button variant="secondary" disabled={value.body.length === 1}
          onClick={() => set(previous => ({ ...previous, body: previous.body.filter((_, i) => i !== index) }))}>Remove section</Button></div>
      </fieldset>;
    })}
    <div><Button variant="secondary" disabled={value.body.length >= 20}
      onClick={() => set(previous => ({ ...previous, body: [...previous.body, { heading: "", text: "" }] }))}>Add notice section</Button></div>
    <ParagraphField label="Consent statement" required value={value.consent_text} onChange={consent_text => set(previous => ({ ...previous, consent_text }))} />
  </>;
}

function SearchFields({ value, set }: { value: WebsiteSettings["search_settings"]; set: Update<WebsiteSettings["search_settings"]> }) {
  return <>{(Object.keys(websitePageLabels) as (keyof typeof websitePageLabels)[]).map(key =>
    <fieldset key={key} className="grid gap-sm rounded border border-border p-md">
      <legend className="px-xs font-title text-card-title">{websitePageLabels[key]}</legend>
      <TextField label="Page title" max={120} value={value[key].title} onChange={title => set(previous => ({ ...previous, [key]: { ...previous[key], title } }))} />
      <ParagraphField label="Meta description" max={300} value={value[key].description}
        onChange={description => set(previous => ({ ...previous, [key]: { ...previous[key], description } }))} />
    </fieldset>)}</>;
}

export function SettingsEditor({ section, initial, media }: {
  section: keyof WebsiteSettings; initial: WebsiteSettings; media: WebsiteMedia[];
}) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [values, setValues] = useState<WebsiteSettings>(() => initial);
  function setter<K extends keyof WebsiteSettings>(key: K): Update<WebsiteSettings[K]> {
    return update => setValues(previous => ({
      ...previous, [key]: typeof update === "function" ? update(previous[key]) : update,
    }));
  }
  const mutation = useMutation({
    mutationFn: () => websiteAdminApi.saveSettings(section, values[section]),
    onSuccess: ({ data }) => {
      setValues(data);
      queryClient.setQueryData(["website", "settings"], { data });
      toast({ title: section === "hours" ? "Opening hours saved" : "Website content saved", variant: "success" });
    },
  });
  return <Card className="max-w-4xl p-lg">
    <form className="grid gap-lg" onSubmit={event => { event.preventDefault(); mutation.mutate(); }}>
      {section === "clinic" && <ClinicFields value={values.clinic} set={setter("clinic")} media={media} />}
      {section === "hours" && <HoursFields value={values.hours} set={setter("hours")} />}
      {section === "hero" && <HeroFields value={values.hero} set={setter("hero")} media={media} />}
      {section === "privacy" && <PrivacyFields value={values.privacy} set={setter("privacy")} />}
      {section === "search_settings" && <SearchFields value={values.search_settings} set={setter("search_settings")} />}
      <SaveBar pending={mutation.isPending} error={mutation.error?.message} />
    </form>
  </Card>;
}
