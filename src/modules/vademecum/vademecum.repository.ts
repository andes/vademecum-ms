import { getRedisClient } from '../../shared/redis/redis.service';

import { VademecumEntry, Drug, Action, VademecumMeta, VademecumStats } from './vademecum.types';

const PREFIX_MED = 'vademecum:med:';
const PREFIX_DROGA = 'vademecum:drogas:';
const PREFIX_ACCION = 'vademecum:acciones:';
const KEY_AUTOCOMPLETE = 'vademecum:autocomplete';
const KEY_META = 'vademecum:meta';
const normalize = (value: string): string => {
    return value
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .trim();
};

const buildSearchText = (entry: { nombre: string; [key: string]: unknown }): string => {
    const codes = [
        ...(Array.isArray(entry.codigoDeBarras) ? entry.codigoDeBarras : []),
        ...(Array.isArray(entry.atcs) ? entry.atcs : []),
    ].map(v => String(v));
    const parts = [entry.nombre, entry.droga_descrip, entry.potencia, ...codes]
        .filter(v => v !== undefined && v !== null && v !== '')
        .map(v => String(v));
    return normalize(parts.join(' '));
};

export class VademecumRepository {

    async searchMedications(params: {
        q?: string;
        action?: string;
        drug?: string;
        atc?: string;
        gtin?: string;
        snomed?: string;
        monodroga?: string;
        limit?: number;
        skip?: number;
    }): Promise<VademecumEntry[]> {
        const redis = getRedisClient();
        const normalizedQ = params.q ? normalize(params.q) : '';
        const normalizedAction = params.action ? normalize(params.action) : '';
        const normalizedDrug = params.drug ? normalize(params.drug) : '';
        const normalizedAtc = params.atc ? normalize(params.atc) : '';
        const normalizedGtin = params.gtin ? normalize(params.gtin) : '';
        const normalizedSnomed = params.snomed ? params.snomed.trim().toLowerCase() : '';
        const normalizedMonodroga = params.monodroga ? normalize(params.monodroga) : '';
        const limit = params.limit ?? 20;
        const skip = params.skip ?? 0;

        if (!normalizedQ && !normalizedAction && !normalizedDrug && !normalizedAtc && !normalizedGtin && !normalizedSnomed && !normalizedMonodroga) {
            return [];
        }

        const matched: Array<{ id: number; nombre: string }> = [];
        let cursor = '0';

        do {
            const [next, keys] = await redis.scan(cursor, 'MATCH', `${PREFIX_MED}*`, 'COUNT', 1000);
            cursor = next;

            if (keys.length > 0) {
                const pipeline = redis.pipeline();
                for (const key of keys) {
                    pipeline.hmget(
                        key,
                        'nombre',
                        'search_text',
                        'potencia',
                        'codigoDeBarras',
                        'accion',
                        'accion_descrip',
                        'droga',
                        'droga_descrip',
                        'atcs',
                        'gtins',
                        'snomed',
                        'ndrogas'
                    );
                }
                const results = await pipeline.exec();
                if (results) {
                    for (let i = 0; i < results.length; i++) {
                        const [, values] = results[i] as [Error | null, Array<string | null> | null];
                        if (!values) {continue;}
                        const [
                            nombre,
                            searchText,
                            potencia,
                            codigoDeBarrasRaw,
                            accion,
                            accionDescrip,
                            droga,
                            drogaDescrip,
                            atcsRaw,
                            gtinsRaw,
                            snomedRaw,
                            ndrogasRaw,
                        ] = values;

                        if (normalizedQ) {
                            const effectiveSearchText = searchText || buildSearchText({
                                nombre: nombre || '',
                                droga_descrip: drogaDescrip ?? undefined,
                                potencia: potencia ?? undefined,
                                codigoDeBarras: this.parseArray(codigoDeBarrasRaw ?? undefined),
                                atcs: this.parseArray(atcsRaw ?? undefined),
                            });
                            if (!effectiveSearchText || !effectiveSearchText.includes(normalizedQ)) {
                                continue;
                            }
                        }
                        if (normalizedAction) {
                            const matchActionId = accion !== null && accion === normalizedAction;
                            const matchActionDesc = accionDescrip !== null && normalize(accionDescrip).includes(normalizedAction);
                            if (!matchActionId && !matchActionDesc) {continue;}
                        }
                        if (normalizedDrug) {
                            const matchDrugId = droga !== null && droga === normalizedDrug;
                            const matchDrugDesc = drogaDescrip !== null && normalize(drogaDescrip).includes(normalizedDrug);
                            if (!matchDrugId && !matchDrugDesc) {continue;}
                        }
                        if (normalizedAtc) {
                            const atcs = this.parseArray(atcsRaw ?? undefined);
                            if (!atcs.some(code => normalize(String(code)).includes(normalizedAtc))) {continue;}
                        }
                        if (normalizedGtin) {
                            const gtins = this.parseArray(gtinsRaw ?? undefined);
                            if (!gtins.some(code => normalize(String(code)).includes(normalizedGtin))) {continue;}
                        }
                        if (normalizedSnomed) {
                            const snomedVal = (snomedRaw || '').trim().toLowerCase();
                            if (snomedVal !== normalizedSnomed) {continue;}
                        }
                        if (normalizedMonodroga) {
                            const ndrogas = this.parseJsonArray(ndrogasRaw ?? undefined);
                            const matchMonodroga = ndrogas.some((nd: Record<string, unknown>) => {
                                return normalize(String(nd.ndroga ?? '')).includes(normalizedMonodroga) ||
                                    normalize(String(nd.pvalor ?? '')).includes(normalizedMonodroga) ||
                                    normalize(String(nd.droga_descrip ?? '')).includes(normalizedMonodroga) ||
                                    normalize(String(nd.nombre ?? '')).includes(normalizedMonodroga);
                            });
                            if (!matchMonodroga) {continue;}
                        }

                        const id = parseInt(keys[i].slice(PREFIX_MED.length), 10);
                        if (!Number.isNaN(id)) {
                            matched.push({ id, nombre: nombre || '' });
                        }
                    }
                }
            }
        } while (cursor !== '0');

        if (matched.length === 0) {return [];}

        matched.sort((a, b) => a.nombre.localeCompare(b.nombre) || a.id - b.id);
        const pageIds = matched.slice(skip, skip + limit).map(m => m.id);
        if (pageIds.length === 0) {return [];}

        return this.getMedicationsByIds(pageIds);
    }

    async searchContaining(term: string, limit = 20): Promise<VademecumEntry[]> {
        return this.searchMedications({ q: term, limit });
    }

    async searchActions(term?: string, limit = 20, skip = 0): Promise<Action[]> {
        return this.searchCatalog(PREFIX_ACCION, term, limit, skip);
    }

    async searchDrugs(term?: string, limit = 20, skip = 0): Promise<Drug[]> {
        return this.searchCatalog(PREFIX_DROGA, term, limit, skip);
    }

    private async searchCatalog(prefix: string, term?: string, limit = 20, skip = 0): Promise<Array<{ id: number; descripcion: string }>> {
        const redis = getRedisClient();
        const normalized = term ? normalize(term) : '';
        const items: Array<{ id: number; descripcion: string }> = [];
        let cursor = '0';

        do {
            const [next, keys] = await redis.scan(cursor, 'MATCH', `${prefix}*`, 'COUNT', 1000);
            cursor = next;

            if (keys.length > 0) {
                const pipeline = redis.pipeline();
                for (const key of keys) {
                    pipeline.hmget(key, 'id', 'descripcion');
                }
                const results = await pipeline.exec();
                if (results) {
                    for (let i = 0; i < results.length; i++) {
                        const [, values] = results[i] as [Error | null, Array<string | null> | null];
                        if (!values) {continue;}
                        const [rawId, descripcion] = values;
                        if (!descripcion) {continue;}
                        if (normalized && !normalize(descripcion).includes(normalized)) {continue;}
                        const id = parseInt(rawId || keys[i].slice(prefix.length), 10);
                        if (!Number.isNaN(id)) {
                            items.push({ id, descripcion });
                        }
                    }
                }
            }
        } while (cursor !== '0');

        items.sort((a, b) => a.descripcion.localeCompare(b.descripcion) || a.id - b.id);
        return items.slice(skip, skip + limit);
    }

    async getStats(): Promise<VademecumStats> {
        const redis = getRedisClient();
        const meta = await redis.hgetall(KEY_META);

        return {
            ultimolog: meta?.ultimolog || null,
            cant_med: parseInt(meta?.cant_med || '0', 10),
            cant_drogas: parseInt(meta?.cant_drogas || '0', 10),
            cant_acciones: parseInt(meta?.cant_acciones || '0', 10),
            fecha_act: meta?.fecha_act || null,
        };
    }

    async getMedicationsByIds(ids: number[]): Promise<VademecumEntry[]> {
        if (ids.length === 0) {return [];}
        const redis = getRedisClient();
        const pipeline = redis.pipeline();

        for (const id of ids) {
            pipeline.hgetall(`${PREFIX_MED}${id}`);
        }

        const results = await pipeline.exec();
        if (!results) {return [];}

        const entries: VademecumEntry[] = [];
        for (let i = 0; i < results.length; i++) {
            const [, data] = results[i] as [Error | null, Record<string, string> | null];
            if (data && Object.keys(data).length > 0) {
                entries.push(this.mapHashToEntry(ids[i], data));
            }
        }
        return entries;
    }

    private mapHashToEntry(id: number, data: Record<string, string>): VademecumEntry {
        return {
            id,
            estado: data.estado || '',
            nombre: data.nombre || '',
            presentacion: data.presentacion || '',
            importado: data.importado || '',
            heladera: data.heladera || '',
            troquel: data.troquel || '',
            codigoDeBarras: this.parseArray(data.codigoDeBarras),
            atcs: this.parseArray(data.atcs),
            iva: data.iva || '',
            laboratorio: parseInt(data.laboratorio || '0', 10),
            tipoDeVenta: parseInt(data.tipoDeVenta || '0', 10),
            controlSaludPublica: parseInt(data.controlSaludPublica || '0', 10),
            tamanio: parseInt(data.tamanio || '0', 10),
            forma: parseInt(data.forma || '0', 10),
            via: parseInt(data.via || '0', 10),
            droga: parseInt(data.droga || '0', 10),
            accion: parseInt(data.accion || '0', 10),
            vigencia: data.vigencia || '',
            precio: parseFloat(data.precio || '0'),
            unidadPotencia: parseInt(data.unidadPotencia || '0', 10),
            potencia: data.potencia || '',
            unidadUnidades: parseInt(data.unidadUnidades || '0', 10),
            unidades: parseInt(data.unidades || '0', 10),
            gtins: this.parseArray(data.gtins),
            gravamen: data.gravamen || '',
            celiacos: data.celiacos || '',
            snomed: data.snomed || '',
            ndrogas: this.parseJsonArray(data.ndrogas),
            cobs: this.parseJsonObject(data.cobs),
            prospecto: parseInt(data.prospecto || '0', 10),
            fecha_act: data.fecha_act || '',
            droga_descrip: data.droga_descrip || undefined,
            accion_descrip: data.accion_descrip || undefined,
        };
    }

    async saveDrug(drug: Drug): Promise<void> {
        const redis = getRedisClient();
        const key = `${PREFIX_DROGA}${drug.id}`;
        const pipeline = redis.pipeline();
        pipeline.hset(key, 'id', drug.id.toString());
        pipeline.hset(key, 'descripcion', drug.descripcion);
        await pipeline.exec();
    }

    async saveAction(action: Action): Promise<void> {
        const redis = getRedisClient();
        const key = `${PREFIX_ACCION}${action.id}`;
        const pipeline = redis.pipeline();
        pipeline.hset(key, 'id', action.id.toString());
        pipeline.hset(key, 'descripcion', action.descripcion);
        await pipeline.exec();
    }

    async saveMedication(entry: { id: number; nombre: string; estado: string; presentacion: string; droga: number; accion: number; snomed: string; precio: number; [key: string]: unknown }): Promise<void> {
        const redis = getRedisClient();
        const key = `${PREFIX_MED}${entry.id}`;
        const hashData: Record<string, string> = {};
        for (const [k, v] of Object.entries(entry)) {
            if (v === undefined || v === null) {continue;}
            if (Array.isArray(v) || typeof v === 'object') {
                hashData[k] = JSON.stringify(v);
            } else {
                hashData[k] = String(v);
            }
        }
        if (Object.keys(hashData).length === 0) {return;}

        hashData.search_text = buildSearchText(entry);

        const pipeline = redis.pipeline();
        for (const [field, value] of Object.entries(hashData)) {
            pipeline.hset(key, field, value);
        }
        pipeline.zadd(KEY_AUTOCOMPLETE, 0, `${entry.nombre.toLowerCase()}|${entry.id}`);
        await pipeline.exec();
    }

    async saveMedications(entries: Array<{ id: number; nombre: string; estado: string; presentacion: string; droga: number; accion: number; snomed: string; precio: number; [key: string]: unknown }>): Promise<number> {
        if (entries.length === 0) {return 0;}
        const redis = getRedisClient();
        const pipeline = redis.pipeline();
        let saved = 0;

        for (const entry of entries) {
            const key = `${PREFIX_MED}${entry.id}`;
            const hashData: Record<string, string> = {};
            for (const [k, v] of Object.entries(entry)) {
                if (v === undefined || v === null) {continue;}
                if (Array.isArray(v) || typeof v === 'object') {
                    hashData[k] = JSON.stringify(v);
                } else {
                    hashData[k] = String(v);
                }
            }
            if (Object.keys(hashData).length === 0) {continue;}

            hashData.search_text = buildSearchText(entry);

            for (const [field, value] of Object.entries(hashData)) {
                pipeline.hset(key, field, value);
            }
            pipeline.zadd(KEY_AUTOCOMPLETE, 0, `${entry.nombre.toLowerCase()}|${entry.id}`);
            saved++;
        }

        await pipeline.exec();
        return saved;
    }

    async updateMedicationPrice(id: number, precio: number, vigencia: string): Promise<void> {
        const redis = getRedisClient();
        const key = `${PREFIX_MED}${id}`;
        const pipeline = redis.pipeline();
        pipeline.hset(key, 'precio', String(precio));
        pipeline.hset(key, 'vigencia', vigencia);
        pipeline.hset(key, 'fecha_act', new Date().toISOString());
        await pipeline.exec();
    }

    async updateMedicationStatus(id: number, estado: string, precio?: number, vigencia?: string): Promise<void> {
        const redis = getRedisClient();
        const key = `${PREFIX_MED}${id}`;
        const pipeline = redis.pipeline();
        pipeline.hset(key, 'estado', estado);
        pipeline.hset(key, 'fecha_act', new Date().toISOString());
        if (precio !== undefined) { pipeline.hset(key, 'precio', String(precio)); }
        if (vigencia !== undefined) { pipeline.hset(key, 'vigencia', vigencia); }
        await pipeline.exec();
    }

    async deleteMedication(id: number): Promise<void> {
        const redis = getRedisClient();
        const key = `${PREFIX_MED}${id}`;
        const data = await redis.hgetall(key);
        if (!data || Object.keys(data).length === 0) {return;}

        const pipeline = redis.pipeline();
        pipeline.del(key);
        pipeline.zrem(KEY_AUTOCOMPLETE, `${(data.nombre || '').toLowerCase()}|${id}`);
        await pipeline.exec();
    }

    async setMeta(meta: Partial<VademecumMeta>): Promise<void> {
        const redis = getRedisClient();
        const data: Record<string, string> = {};
        for (const [k, v] of Object.entries(meta)) {
            if (v !== undefined && v !== null) {data[k] = String(v);}
        }
        if (Object.keys(data).length === 0) {return;}

        const pipeline = redis.pipeline();
        for (const [field, value] of Object.entries(data)) {
            pipeline.hset(KEY_META, field, value);
        }
        await pipeline.exec();
    }

    async clearAll(): Promise<void> {
        const redis = getRedisClient();
        const keys = await redis.keys('vademecum:*');
        if (keys.length > 0) {
            await redis.del(...keys);
        }
    }

    async countMedications(): Promise<number> {
        const redis = getRedisClient();
        return redis.zcard(KEY_AUTOCOMPLETE);
    }

    private parseArray(value: string | undefined): string[] {
        if (!value) {return [];}
        try { return JSON.parse(value); } catch { return []; }
    }

    private parseJsonArray(value: string | undefined): Array<{ ndroga: number; pvalor: string; punidad: number }> {
        if (!value) {return [];}
        try { return JSON.parse(value); } catch { return []; }
    }

    private parseJsonObject(value: string | undefined): Record<string, unknown> {
        if (!value) {return {};}
        try { return JSON.parse(value); } catch { return {}; }
    }
}
