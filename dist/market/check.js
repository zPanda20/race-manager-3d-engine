/** Everything that is wrong with a market while a season is on. An empty list: nothing. */
export function marketProblems(state) {
    const out = [];
    const once = (what, ids) => {
        if (new Set(ids).size !== ids.length)
            out.push(`two ${what} have the same id`);
    };
    const seats = state.teams.flatMap((t) => t.seats);
    once('drivers', state.drivers.map((d) => d.id));
    once('teams', state.teams.map((t) => t.id));
    once('seats', seats.map((s) => s.id));
    const known = new Set(state.drivers.map((d) => d.id));
    const makers = new Set(state.manufacturers.map((m) => m.id));
    const partners = new Set(state.oilPartners.map((p) => p.id));
    once('oil partners', state.oilPartners.map((p) => p.id));
    const contracts = new Map(state.contracts.map((c) => [c.driver, c]));
    if (contracts.size !== state.contracts.length)
        out.push('a driver has two contracts');
    const customers = new Map();
    for (const t of state.teams)
        if (t.kind === 'customer')
            customers.set(t.manufacturer, (customers.get(t.manufacturer) ?? 0) + 1);
    for (const m of state.manufacturers)
        if ((customers.get(m.id) ?? 0) > m.customerSlots)
            out.push(`${m.id} has ${customers.get(m.id)} customer teams and room for ${m.customerSlots}`);
    const racing = new Set();
    for (const team of state.teams) {
        if (!makers.has(team.manufacturer))
            out.push(`${team.id}: unknown manufacturer "${team.manufacturer}"`);
        if (team.kind === 'customer' && team.manufacturerUntil < state.season)
            out.push(`${team.id}'s deal with ${team.manufacturer} has run out`);
        if (!partners.has(team.oil.partner))
            out.push(`${team.id}: unknown oil partner "${team.oil.partner}"`);
        else if (team.oil.until < state.season)
            out.push(`${team.id}'s deal with ${team.oil.partner} has run out`);
        const leads = team.seats.filter((s) => s.driver && contracts.get(s.driver)?.status === 'lead');
        if (leads.length > 1)
            out.push(`${team.id} has two lead drivers`);
        for (const { id, driver, cover } of team.seats) {
            if (cover) {
                if (!known.has(cover))
                    out.push(`${id}: unknown driver "${cover}"`);
                if (contracts.has(cover))
                    out.push(`${cover} stands in at ${id} and has a contract`);
                if (racing.has(cover))
                    out.push(`${cover} has two seats`);
                racing.add(cover);
            }
            if (driver === null) {
                out.push(`${id} has no driver`);
                continue;
            }
            if (racing.has(driver))
                out.push(`${driver} has two seats`);
            racing.add(driver);
            if (!known.has(driver))
                out.push(`${id}: unknown driver "${driver}"`);
            const contract = contracts.get(driver);
            if (!contract)
                out.push(`${driver} races without a contract`);
            else if ((contract.holder.type === 'team' ? contract.holder.id : contract.placedAt) !== team.id)
                out.push(`${driver} races for ${team.id} on another team's contract`);
            else if (contract.holder.type === 'manufacturer' && contract.holder.id !== team.manufacturer)
                out.push(`${driver} is ${contract.holder.id}'s driver, but ${team.id} races with ${team.manufacturer}`);
            else if (contract.from > state.season || contract.until < state.season)
                out.push(`${driver}'s contract isn't for season ${state.season}`);
        }
    }
    for (const driver of contracts.keys())
        if (!racing.has(driver))
            out.push(`${driver} has a contract but no seat`);
    return out;
}
