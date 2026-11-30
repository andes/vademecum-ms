import { VademecumRepository } from './vademecum.repository';
import { VademecumEntry, Action, Drug } from './vademecum.types';
import { SearchMedicationsDTO, SearchCatalogDTO } from './vademecum.dto';

export class VademecumService {
    constructor(private readonly repository: VademecumRepository) {}

    async searchMedications(params: SearchMedicationsDTO): Promise<VademecumEntry[]> {
        const { q, action, drug, limit } = params;

        if (!q && !action && !drug) {return [];}

        return this.repository.searchMedications({ q, action, drug, limit });
    }

    async searchActions(params: SearchCatalogDTO): Promise<Action[]> {
        return this.repository.searchActions(params.q, params.limit);
    }

    async searchDrugs(params: SearchCatalogDTO): Promise<Drug[]> {
        return this.repository.searchDrugs(params.q, params.limit);
    }
}
