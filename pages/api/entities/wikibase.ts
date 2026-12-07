import { NextApiRequest, NextApiResponse } from "next";
import { fetcher } from '@/bin/data/fetcher';
import { EntityId } from "@/types/entity-id";
import {
    parseWikibaseInstance,
    wikibaseInstanceUrl,
} from '@/lib/wikibase/instances';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
    
    const { id, live } = req.query;

    if (typeof id !== "string") { 
        return res
        .status(400)
        .json({
            message: "Entity Id is missing or not valid!"
        })
    };

    const instance = parseWikibaseInstance(live);
    if (!instance) {
        return res
        .status(400)
        .json({
            message: "Query param 'live' must be 'prod' or 'live'."
        })
    }

    try{
        const wikibaseData = fetcher(wikibaseInstanceUrl(instance));
        const result = await wikibaseData.entities.single(id as EntityId);

        return res.status(200).json(result);
    } catch(e) {
        console.error("wikibase api error", e);
        console.error('Error details:', JSON.stringify(e, null, 2));
        return res
        .status(500)
        .json({
            message: "Wikibase request was not possible."
        })
    }
}
