import type { AstroGlobal } from "astro";
import { getEmDashCollection, getTaxonomyTerms } from "emdash";

const PER_PAGE = 9;

const licenseStatusOptions = [
	{ value: "licensed", label: "Berizin" },
	{ value: "warning", label: "Peringatan" },
	{ value: "revoked", label: "Dicabut" },
];

export async function loadHomepage(Astro: AstroGlobal) {
	const params = Astro.url.searchParams;

	const exchangeTerms = await getTaxonomyTerms("exchange", { includeCounts: false });
	const clearingTerms = await getTaxonomyTerms("clearing", { includeCounts: false });
	const exchangeSlugs = new Set(exchangeTerms.map((term) => term.slug));
	const clearingSlugs = new Set(clearingTerms.map((term) => term.slug));
	const licenseStatusSlugs = new Set(licenseStatusOptions.map((option) => option.value));

	const q = (params.get("q") ?? "").trim();
	const requestedCommission = params.get("commission") ?? "";
	const commission =
		requestedCommission === "none" || requestedCommission === "yes"
			? requestedCommission
			: "";
	const requestedExchange = params.get("exchange") ?? "";
	const exchange = exchangeSlugs.has(requestedExchange) ? requestedExchange : "";
	const requestedClearing = params.get("clearing") ?? "";
	const clearing = clearingSlugs.has(requestedClearing) ? requestedClearing : "";
	const requestedLicenseStatus = params.get("license_status") ?? "";
	const licenseStatus = licenseStatusSlugs.has(requestedLicenseStatus)
		? requestedLicenseStatus
		: "";
	const spa = params.get("spa") === "1";
	const warning = params.get("warning") === "1";
	const sort: "az" | "verified" = params.get("sort") === "verified" ? "verified" : "az";
	const requestedPage = Number.parseInt(params.get("page") ?? "1", 10);
	const pageNumber = Number.isFinite(requestedPage) && requestedPage > 0 ? requestedPage : 1;
	const hasActiveFilters = Boolean(
		q || commission || exchange || clearing || licenseStatus || spa || warning,
	);

	const where: Record<string, string | string[]> = {};
	if (commission) where.commission = commission;
	if (exchange) where.exchange = exchange;
	if (clearing) where.clearing = clearing;
	if (licenseStatus) where.license_status = licenseStatus;
	if (spa) where.has_spa = "yes";
	if (warning) where.has_warning = "yes";

	const orderBy: Record<string, "asc" | "desc"> =
		sort === "verified"
			? { verified_at: "desc", name: "asc" }
			: { name: "asc" };

	const {
		entries: brokerEntries,
		error: brokersError,
		cacheHint: brokersCacheHint,
	} = await getEmDashCollection("brokers", {
		status: "published",
		where,
		orderBy,
		limit: 100,
	});
	if (brokersError) throw brokersError;
	if (Astro.cache?.enabled) Astro.cache.set(brokersCacheHint);

	let summaryBrokers = brokerEntries;
	if (Object.keys(where).length > 0) {
		const { entries, error, cacheHint } = await getEmDashCollection("brokers", {
			status: "published",
			orderBy: { name: "asc" },
			limit: 100,
		});
		if (error) throw error;
		if (Astro.cache?.enabled) Astro.cache.set(cacheHint);
		summaryBrokers = entries;
	}

	const totalBrokerCount = summaryBrokers.length;
	const licensedBrokerCount = summaryBrokers.filter(
		(broker) => broker.data.license_status === "licensed",
	).length;
	const warningBrokerCount = summaryBrokers.filter(
		(broker) => broker.data.has_warning === "yes",
	).length;
	const latestVerifiedTime = summaryBrokers.reduce((latest, broker) => {
		const time = Date.parse(broker.data.verified_at ?? "");
		return Number.isNaN(time) ? latest : Math.max(latest, time);
	}, 0);

	const queryTerms = q.toLocaleLowerCase("id-ID").split(/\s+/).filter(Boolean);
	const filteredBrokers = brokerEntries.filter((broker) => {
		if (queryTerms.length === 0) return true;
		const data = broker.data;
		const haystack = [data.name, data.license_number, data.domain, data.regulator]
			.filter(Boolean)
			.join(" ")
			.toLocaleLowerCase("id-ID");
		return queryTerms.every((term) => haystack.includes(term));
	});

	const total = filteredBrokers.length;
	const totalPages = Math.max(1, Math.ceil(total / PER_PAGE));
	const currentPage = Math.min(pageNumber, totalPages);
	const startIndex = (currentPage - 1) * PER_PAGE;
	const pageBrokers = filteredBrokers.slice(startIndex, startIndex + PER_PAGE);
	const rangeStart = total === 0 ? 0 : startIndex + 1;
	const rangeEnd = total === 0 ? 0 : startIndex + pageBrokers.length;

	const filterParams = new URLSearchParams();
	if (q) filterParams.set("q", q);
	if (commission) filterParams.set("commission", commission);
	if (exchange) filterParams.set("exchange", exchange);
	if (clearing) filterParams.set("clearing", clearing);
	if (licenseStatus) filterParams.set("license_status", licenseStatus);
	if (spa) filterParams.set("spa", "1");
	if (warning) filterParams.set("warning", "1");

	const listHref = (nextSort: "az" | "verified", page = 1) => {
		const nextParams = new URLSearchParams(filterParams);
		nextParams.set("sort", nextSort);
		if (page > 1) nextParams.set("page", String(page));
		return `/?${nextParams.toString()}#direktori`;
	};

	const updatedDateFormatter = new Intl.DateTimeFormat("id-ID", {
		day: "2-digit",
		month: "short",
		year: "numeric",
		timeZone: "Asia/Jakarta",
	});
	const updatedDateLabel = latestVerifiedTime
		? updatedDateFormatter.format(new Date(latestVerifiedTime))
		: "—";

	return {
		hero: { q },
		summary: {
			totalBrokerCount,
			licensedBrokerCount,
			warningBrokerCount,
			updatedDateLabel,
		},
		directory: {
			q,
			commission,
			exchange,
			clearing,
			licenseStatus,
			spa,
			warning,
			sort,
			exchangeTerms,
			clearingTerms,
			licenseStatusOptions,
			hasActiveFilters,
			total,
			rangeStart,
			rangeEnd,
			currentPage,
			totalPages,
			pageBrokers,
			listHref,
		},
	};
}

export type HomepageData = Awaited<ReturnType<typeof loadHomepage>>;
