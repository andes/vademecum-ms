import { VademecumRepository } from './vademecum.repository';
import { VademecumEntry, Action, Drug } from './vademecum.types';
import { SearchMedicationsDTO, SearchCatalogDTO } from './vademecum.dto';

export class VademecumService {
    constructor(private readonly repository: VademecumRepository) {}

    async searchMedications(params: SearchMedicationsDTO): Promise<VademecumEntry[]> {
        const { q, action, drug, atc, gtin, snomed, monodroga, limit, skip } = params;

        if (!q && !action && !drug && !atc && !gtin && !snomed && !monodroga) {return [];}

        return this.repository.searchMedications({ q, action, drug, atc, gtin, snomed, monodroga, limit, skip });
    }

    async searchActions(params: SearchCatalogDTO): Promise<Action[]> {
        return this.repository.searchActions(params.q, params.limit, params.skip);
    }

    async searchDrugs(params: SearchCatalogDTO): Promise<Drug[]> {
        return this.repository.searchDrugs(params.q, params.limit, params.skip);
    }
}
