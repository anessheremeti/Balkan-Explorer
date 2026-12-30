import {
  Car,
  Bus,
  Building2,
  Minus,
  Plus,
  Wand2,
  DollarSign,
  Euro,
  PoundSterling as Pound,
} from "lucide-react";
import React, { useState, useEffect, useMemo } from "react";

import Navbar from "../../components/Navbar/Navbar";
import PageIntro from "../../components/PageIntro/PageIntro";
import PlanSection from "../PlanSection";
import Footer from "../../components/Footer/Footer";
import GeneratingModal from "../../components/GeneratingModal/GeneratingModal";
import { useTheme } from "../../context/ThemeContext";
import { useTranslation } from "react-i18next";
import { findDestinationOption } from "../../constants/allowedDestinations";
import DestinationCombobox from "../../components/DestinationCombobox/DestinationCombobox";
import StartingLocationInput from "../../components/StartingLocationInput/StartingLocationInput";
import { useDetectLocation } from "../../hooks/useDetectLocation";
import { getPendingTripId, setPendingTripId as persistPendingTripId } from "../../hooks/usePendingTrip";
import {
  validateTripForm,
  LOCATION_INPUT_REGEX,
  type TripFormErrors,
} from "../../validations/tripFormValidation";
import { NetworkError, submitServiceWithItineraryFast } from "../../hooks/submitService";
import HomeSections from "./home/HomeSections";
import type { RouteIdea } from "./home/homeContent";

type TravelStyle = "road" | "bus" | "resort";
type Currency = "USD" | "EUR" | "GBP";

interface MainpageProps {
  onTripCreated?: (tripId: string) => void;
}

function toDateString(d: Date): string {
  return d.toISOString().split("T")[0];
}

function deriveDuration(start: string, end: string): number {
  return Math.ceil(
    (new Date(end).getTime() - new Date(start).getTime()) / 86_400_000
  );
}

// Destination pre-filled from the Destinations page click, resolved to a
// dataset entry when possible. Read once per mount by both state initializers.
function getStoredDestination(): { value: string; confirmed: boolean } {
  const stored: string | null = JSON.parse(
    localStorage.getItem("selectedDestination") || "null"
  );
  const option = findDestinationOption(stored ?? "");
  return { value: option?.value ?? stored ?? "", confirmed: !!option };
}

const CurrencyIcon: React.FC<{ currency: Currency }> = ({ currency }) => {
  if (currency === "USD") return <DollarSign size={18} className="text-sky-500" />;
  if (currency === "EUR") return <Euro size={18} className="text-sky-500" />;
  return <Pound size={18} className="text-sky-500" />;
};

const Mainpage: React.FC<MainpageProps> = ({ onTripCreated }) => {
  const { theme } = useTheme();
  const { t } = useTranslation();
  const isDark = theme === "dark";

  const TRAVEL_STYLES = useMemo(
    () => [
      { id: "road", label: t("road_trip"), icon: Car },
      { id: "bus", label: t("budget_bus"), icon: Bus },
      { id: "resort", label: t("resort_stay"), icon: Building2 },
    ],
    [t]
  );

  const today = toDateString(new Date());
  const defaultReturn = toDateString(new Date(Date.now() + 7 * 86_400_000));

  // ── Form state ──────────────────────────────────────────────────────────
  const [starting_date, setStartingDate] = useState<string>(today);
  const [returning_date, setReturningDate] = useState<string>(defaultReturn);
  const [starting_location, setStarting_location] = useState<string>("");
  const [destination, setDestination] = useState<string>(() => getStoredDestination().value);
  const [destinationConfirmed, setDestinationConfirmed] = useState<boolean>(() => getStoredDestination().confirmed);
  const [travelers, setTravelers] = useState<number>(2);
  const [travel_style, setStyle] = useState<TravelStyle>("road");
  // Budget may be pre-filled by a deal's "Plan this trip" (min 500 enforced)
  const [budget_total, setBudget_total] = useState<string>(() => {
    const stored = Number(localStorage.getItem("selectedBudget"));
    return String(Number.isFinite(stored) && stored >= 500 ? stored : 500);
  });
  const [currency, setCurrency] = useState<Currency>("USD");

  // ── UI state ────────────────────────────────────────────────────────────
  const [errors, setErrors] = useState<TripFormErrors>({});
  const [loading, setLoading] = useState(false);
  // Restored from sessionStorage on mount so a reload mid-generation resumes
  // the progress screen instead of falling back to "no trip found" (the
  // background itinerary write may not have landed in Supabase yet).
  const [pendingTripId, setPendingTripId] = useState<string | null>(() => getPendingTripId());
  const [showIntro, setShowIntro] = useState(() => !sessionStorage.getItem("intro_shown"));
  const [userId] = useState<string | null>(() => sessionStorage.getItem("user_id"));
  // Mirrors PlanSection's own poll-driven `generating` state — true from the
  // moment a trip id exists until the itinerary is actually ready.
  const [tripGenerating, setTripGenerating] = useState(false);
  // Spans the whole request: the synchronous submit (loading) plus the
  // async poll for AI/place generation (tripGenerating) — used to show the
  // mobile progress sheet and to block a second submit while either is true.
  const isBuildingItinerary = loading || tripGenerating;

  const { detecting, detectError, detectLocation } = useDetectLocation(setStarting_location);

  // Guests get a stable UUID identity (read later by the submit service)
  useEffect(() => {
    if (!localStorage.getItem("guest_id")) {
      localStorage.setItem("guest_id", crypto.randomUUID());
    }
    // Deal prefill is one-shot — consume it so it doesn't stick around
    localStorage.removeItem("selectedBudget");
  }, []);

  const increaseTravelers = () => setTravelers((prev) => Math.min(prev + 1, 20));
  const decreaseTravelers = () => setTravelers((prev) => Math.max(1, prev - 1));

  const onHandleStartingLocation = (value: string) => {
    if (value === "" || LOCATION_INPUT_REGEX.test(value)) {
      setStarting_location(value);
    }
  };

  const resetForm = () => {
    setStartingDate(today);
    setReturningDate(defaultReturn);
    setTravelers(2);
    setStyle("road");
    setBudget_total('500');
    setCurrency("USD");
    setErrors({});
    localStorage.removeItem("selectedDestination");
  };

  const onSubmitHandler = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();

    // Validation may geocode the starting location (async) — show the loading
    // state so double-submits are blocked while it runs.
    setLoading(true);
    const newErrors = await validateTripForm({
      starting_location,
      destination,
      destinationConfirmed,
      starting_date,
      returning_date,
      travel_style,
      budget_total,
    });
    setErrors(newErrors);
    if (Object.keys(newErrors).length > 0) {
      setLoading(false);
      return;
    }

    try {
      const formData = {
        title: `${starting_location} → ${destination}`,
        starting_location,
        destination,
        starting_date,
        returning_date,
        travelers,
        travel_style,
        budget_total: Number(budget_total),
        currency,
      };

      const result = await submitServiceWithItineraryFast(formData);
      sessionStorage.setItem("iterinary", JSON.stringify(formData));
      if (result?.trip?.id) {
        resetForm();
        persistPendingTripId(result.trip.id);
        setPendingTripId(result.trip.id);
        onTripCreated?.(result.trip.id);
      }
    } catch (error) {
      console.error("Submission failed:", error);
      setErrors({
        form:
          error instanceof NetworkError
            ? t("error_server_unreachable")
            : (error as Error).message || t("error_trip_failed"),
      });
    } finally {
      setLoading(false);
    }
  };

  const pickDestination = (city: string) => {
    const option = findDestinationOption(city);
    if (!option) return;
    setDestination(option.value);
    setDestinationConfirmed(true);
    setErrors((prev) => ({ ...prev, destination: undefined }));
  };

  const pickOrigin = (city: string) => {
    setStarting_location(city);
    setErrors((prev) => ({ ...prev, starting_location: undefined }));
  };

  // Brings the form back into view after a pick further down the page, and
  // moves focus to the next thing to fill in (or the submit button).
  const scrollToForm = (originFilled: boolean) => {
    const form = document.getElementById("trip-form");
    if (!form) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    form.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
    const target = originFilled
      ? form.querySelector<HTMLElement>('button[type="submit"]')
      : form.querySelector<HTMLElement>("input");
    target?.focus({ preventScroll: true });
  };

  const applyRoute = (route: RouteIdea) => {
    pickDestination(route.to);
    pickOrigin(route.fromValue);
    setStyle(route.style);
    const start = starting_date || today;
    setReturningDate(toDateString(new Date(new Date(start).getTime() + route.days * 86_400_000)));
    setErrors({});
    scrollToForm(true);
  };

  const sections = (
    <HomeSections
      onUseRoute={applyRoute}
      onStart={() => scrollToForm(!!starting_location.trim())}
    />
  );

  return (
    <div className={`w-full min-h-screen ${isDark ? "bg-slate-950" : "bg-white"}`}>
      {showIntro && (
        <PageIntro
          onComplete={() => {
            sessionStorage.setItem('intro_shown', '1');
            setShowIntro(false);
          }}
        />
      )}
      <Navbar />

      <main className={`${isDark ? "bg-slate-950" : "bg-white"}`}>
        {/* HERO */}
        <section className="px-4 sm:px-6 lg:px-12 pt-8 lg:pt-16 pb-6 sm:pb-12">
          <div className="max-w-7xl mx-auto flex flex-col items-center text-center gap-4 sm:gap-6">
            <h1
              className={`font-bold leading-tight tracking-tight text-3xl sm:text-5xl md:text-6xl lg:text-7xl ${
                isDark ? "text-slate-50" : "text-gray-900"
              }`}
            >
              {t("discover the hidden Balkans")}
            </h1>

            <p className={`text-base sm:text-xl max-w-2xl ${isDark ? "text-slate-400" : "text-gray-600"}`}>
              {t("create a personalized itenary")}
            </p>
          </div>
        </section>

        {/* FORM */}
        <section className="px-4 sm:px-6 lg:px-12 pb-16">
          <div className="max-w-5xl mx-auto">
            <div className="h-1.5 w-full bg-linear-to-r from-sky-400 via-sky-500 to-blue-600 rounded-t-2xl" />

            <form
              id="trip-form"
              onSubmit={onSubmitHandler}
              className={`border rounded-b-2xl shadow-lg p-4 sm:p-8 lg:p-10 space-y-5 sm:space-y-8 ${
                isDark ? "bg-slate-900 border-slate-700" : "bg-white border-slate-200"
              }`}
            >
              {/* FROM + DESTINATION */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {/* FROM */}
                <div className="space-y-2">
                  <label className={`text-sm font-semibold ${isDark ? "text-gray-300" : "text-slate-900"}`}>
                    {t("starting_from")}
                  </label>

                  <StartingLocationInput
                    value={starting_location}
                    onChange={onHandleStartingLocation}
                    onDetect={detectLocation}
                    detecting={detecting}
                    isDark={isDark}
                    placeholder={t("where")}
                    maxLength={40}
                  />

                  {errors.starting_location && (
                    <p className={`text-xs ${isDark ? "text-red-400" : "text-red-500"}`}>
                      {errors.starting_location}
                    </p>
                  )}
                  {detectError && !errors.starting_location && (
                    <p className={`text-xs ${isDark ? "text-amber-400" : "text-amber-600"}`}>
                      {detectError}
                    </p>
                  )}
                  {starting_location.length > 28 && (
                    <p className={`text-xs text-right ${starting_location.length >= 40 ? "text-red-500" : isDark ? "text-slate-500" : "text-slate-400"}`}>
                      {starting_location.length}/40
                    </p>
                  )}
                </div>

                {/* DESTINATION */}
                <div className="space-y-2">
                  <label className={`text-sm font-semibold ${isDark ? "text-gray-300" : "text-slate-900"}`}>
                    {t("destination")}
                    <span className="hidden sm:inline ml-2 text-xs font-normal text-slate-500">
                      Kosovo · Albania · North Macedonia · Montenegro
                    </span>
                    <span className="sm:hidden block text-xs font-normal mt-0.5 text-slate-500">
                      Kosovo · Albania · N. Macedonia · Montenegro
                    </span>
                  </label>

                  <DestinationCombobox
                    value={destination}
                    confirmed={destinationConfirmed}
                    onChange={(val, isConfirmed) => {
                      if (val === "" || LOCATION_INPUT_REGEX.test(val)) {
                        setDestination(val);
                      }
                      setDestinationConfirmed(isConfirmed);
                      if (isConfirmed) setErrors((prev) => ({ ...prev, destination: undefined }));
                    }}
                    isDark={isDark}
                    hasError={!!errors.destination}
                  />

                  {errors.destination && (
                    <p className={`text-xs ${isDark ? "text-red-400" : "text-red-500"}`}>
                      {errors.destination}
                    </p>
                  )}
                </div>
              </div>

              {/* DATES + TRAVELERS */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                {/* DATES */}
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <label className={`text-sm font-semibold ${isDark ? "text-gray-300" : "text-slate-900"}`}>
                      {t("dates")}
                    </label>
                    {starting_date && returning_date && returning_date > starting_date && (
                      <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-sky-100 text-sky-700">
                        {deriveDuration(starting_date, returning_date)} {t("days")}
                      </span>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label htmlFor="trip-starting-date" className={`text-xs font-medium ${isDark ? "text-slate-400" : "text-slate-500"}`}>
                        {t("departure")}
                      </label>
                      <input
                        id="trip-starting-date"
                        type="date"
                        value={starting_date}
                        min={today}
                        onChange={(e) => {
                          setStartingDate(e.target.value);
                          if (returning_date && returning_date <= e.target.value) {
                            setReturningDate(
                              toDateString(new Date(new Date(e.target.value).getTime() + 86_400_000))
                            );
                          }
                          setErrors((prev) => ({ ...prev, starting_date: undefined }));
                        }}
                        className={`w-full px-3 py-2.5 rounded-xl border text-sm ${
                          isDark
                            ? "bg-slate-800 text-slate-300 border-slate-700"
                            : "bg-slate-50 border-slate-200 text-slate-800"
                        } ${errors.starting_date ? "border-red-400" : ""}`}
                      />
                      {errors.starting_date && (
                        <p className="text-red-500 text-xs">{errors.starting_date}</p>
                      )}
                    </div>

                    <div className="space-y-1">
                      <label htmlFor="trip-returning-date" className={`text-xs font-medium ${isDark ? "text-slate-400" : "text-slate-500"}`}>
                        {t("return")}
                      </label>
                      <input
                        id="trip-returning-date"
                        type="date"
                        value={returning_date}
                        min={
                          starting_date
                            ? toDateString(new Date(new Date(starting_date).getTime() + 86_400_000))
                            : today
                        }
                        onChange={(e) => {
                          setReturningDate(e.target.value);
                          setErrors((prev) => ({ ...prev, returning_date: undefined }));
                        }}
                        className={`w-full px-3 py-2.5 rounded-xl border text-sm ${
                          isDark
                            ? "bg-slate-800 text-slate-300 border-slate-700"
                            : "bg-slate-50 border-slate-200 text-slate-800"
                        } ${errors.returning_date ? "border-red-400" : ""}`}
                      />
                      {errors.returning_date && (
                        <p className="text-red-500 text-xs">{errors.returning_date}</p>
                      )}
                    </div>
                  </div>
                </div>

                {/* TRAVELERS */}
                <div className="space-y-2">
                  <label className={`text-sm font-semibold ${isDark ? "text-gray-300" : "text-slate-900"}`}>
                    {t("travelers")}
                  </label>

                  <div
                    className={`flex items-center mt-2 sm:mt-6 justify-between border rounded-xl p-2 ${
                      isDark ? "bg-slate-800 border-slate-700" : "bg-slate-50 border-slate-200"
                    }`}
                  >
                    <button type="button" onClick={decreaseTravelers} aria-label="Decrease travelers" className="p-2">
                      <Minus size={16} />
                    </button>
                    <span className={`text-sm font-semibold ${isDark ? "text-gray-300" : "text-slate-900"}`}>
                      {travelers}
                    </span>
                    <button type="button" onClick={increaseTravelers} aria-label="Increase travelers" className="p-2">
                      <Plus size={16} />
                    </button>
                  </div>
                </div>
              </div>

              {/* TRAVEL STYLE */}
              <div className="space-y-3">
                <label className={`text-sm font-semibold ${isDark ? "text-gray-300" : "text-slate-900"}`}>
                  {t("travelStyle")}
                </label>

                <div className="grid grid-cols-3 gap-2 sm:gap-3">
                  {TRAVEL_STYLES.map(({ id, label, icon: Icon }) => {
                    const active = travel_style === id;
                    return (
                      <button
                        type="button"
                        key={id}
                        onClick={() => setStyle(id as TravelStyle)}
                        className={`flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-2 py-3 rounded-xl border transition-all duration-200 hover:cursor-pointer ${
                          active
                            ? "bg-sky-700 text-white border-sky-700 shadow-md"
                            : isDark
                            ? "bg-slate-900 text-slate-200 border-slate-700 hover:bg-slate-800"
                            : "bg-white text-slate-700 border-slate-300 hover:bg-slate-100"
                        }`}
                      >
                        <Icon size={18} />
                        <span className="font-medium text-xs sm:text-sm leading-tight text-center">{label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* BUDGET */}
              <div className="space-y-2">
                <label className={`text-sm font-semibold ${isDark ? "text-gray-300" : "text-slate-900"}`}>
                  {t("your budget")}
                </label>

                <div className="relative">
                  <div className="absolute left-3 top-1/2 -translate-y-1/2">
                    <CurrencyIcon currency={currency} />
                  </div>
                  <input
                    type="text"
                    value={budget_total}
                    
                       pattern="[0-9]*"
                    onChange={(e) => setBudget_total(e.target.value)}
                    placeholder="e.g. 1500"
                    className={`w-full pl-10 pr-20 py-3 rounded-xl border font-semibold ${
                      isDark
                        ? "bg-slate-800 text-slate-300 border-slate-700 placeholder:text-slate-500"
                        : "bg-slate-50 border-slate-200 text-slate-800 placeholder:text-slate-400"
                    }`}
                  />
                  <select
                    value={currency}
                    onChange={(e) => setCurrency(e.target.value as Currency)}
                    aria-label={t("currency")}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-bold bg-sky-100 text-sky-700 px-2 py-1 rounded"
                  >
                    <option value="USD">USD</option>
                    <option value="EUR">EUR</option>
                    <option value="GBP">GBP</option>
                  </select>
                </div>

                {errors.budget_total && (
                  <p className="text-red-500 text-xs">{errors.budget_total}</p>
                )}
              </div>

              {errors.form && (
                <p
                  role="alert"
                  className={`rounded-xl border px-4 py-3 text-sm ${
                    isDark
                      ? "border-red-900 bg-red-950 text-red-200"
                      : "border-red-200 bg-red-50 text-red-700"
                  }`}
                >
                  {errors.form}
                </p>
              )}

              {/* SUBMIT */}
              <button
                type="submit"
                disabled={isBuildingItinerary}
                className="w-full flex items-center justify-center gap-2 bg-slate-900 text-white py-3.5 sm:py-4 rounded-xl hover:cursor-pointer font-semibold text-sm sm:text-base hover:bg-slate-800 active:scale-[0.98] transition disabled:opacity-50"
              >
                {isBuildingItinerary ? "Creating..." : t("build_itinerary", "Build my itinerary")}
                <Wand2 className="text-sky-400" size={18} />
              </button>
            </form>
          </div>
        </section>

        <PlanSection pendingTripId={pendingTripId} userId={userId} onGeneratingChange={setTripGenerating} />
        {sections}
        <Footer />
      </main>
      <GeneratingModal open={isBuildingItinerary} />
    </div>
  );
};

export default Mainpage;
