import argparse
import datetime as dt
import boto3


def get_table_name_from_stack(stack_name: str, region: str) -> str:
    cf = boto3.client("cloudformation", region_name=region)
    stacks = cf.describe_stacks(StackName=stack_name)["Stacks"]
    for out in stacks[0].get("Outputs", []):
        if out["OutputKey"] == "TableName":
            return out["OutputValue"]
    raise RuntimeError(f"TableName output not found in stack '{stack_name}'")


def seed(table_name: str, region: str) -> None:
    ddb = boto3.resource("dynamodb", region_name=region)
    table = ddb.Table(table_name)

    now = dt.datetime.now(dt.timezone.utc)
    t_fresh = now.isoformat()
    t_older = (now - dt.timedelta(minutes=25)).isoformat()

    # Fake demo shelters and blanket stock hubs across the 4 preset zones
    resources = [
        {
            "resourceId": "SHELTER-NS-1",
            "resourceType": "SHELTER",
            "name": "North Station Night Shelter A",
            "zone": "NORTH_STATION",
            "freeCount": 2,
            "heldCount": 0,
            "essentialsCount": 5,
            "latestEssentialsNote": "Woolen caps & gloves",
            "lastUpdated": t_fresh,
            "addressHint": "Gate 2 Lane, North Station",
        },
        {
            "resourceId": "SHELTER-NS-2",
            "resourceType": "SHELTER",
            "name": "North Station Community Hall B",
            "zone": "NORTH_STATION",
            "freeCount": 3,
            "heldCount": 0,
            "essentialsCount": 4,
            "latestEssentialsNote": "Sleeping mats & socks",
            "lastUpdated": t_older,
            "addressHint": "Parcel Yard Road, North Station",
        },
        {
            "resourceId": "HUB-NS-1",
            "resourceType": "BLANKET_HUB",
            "name": "North Station Blanket Van",
            "zone": "NORTH_STATION",
            "freeCount": 6,
            "heldCount": 0,
            "jacketsCount": 11,
            "lastUpdated": t_fresh,
            "addressHint": "Auto Stand Booth, North Station",
        },
        {
            "resourceId": "SHELTER-CM-1",
            "resourceType": "SHELTER",
            "name": "Central Market RaenBasera",
            "zone": "CENTRAL_MARKET",
            "freeCount": 3,
            "heldCount": 0,
            "essentialsCount": 7,
            "latestEssentialsNote": "Room heaters & thermals",
            "lastUpdated": t_fresh,
            "addressHint": "Clock Tower Backside, Central Market",
        },
        {
            "resourceId": "HUB-CM-1",
            "resourceType": "BLANKET_HUB",
            "name": "Central Market Blanket Point",
            "zone": "CENTRAL_MARKET",
            "freeCount": 5,
            "heldCount": 0,
            "jacketsCount": 6,
            "lastUpdated": t_fresh,
            "addressHint": "Sabzi Mandi Gate, Central Market",
        },
        {
            "resourceId": "SHELTER-RG-1",
            "resourceType": "SHELTER",
            "name": "Riverfront Ghat Shelter",
            "zone": "RIVERFRONT_GHAT",
            "freeCount": 1,
            "heldCount": 0,
            "essentialsCount": 6,
            "latestEssentialsNote": "Hot-water bags & gloves",
            "lastUpdated": t_fresh,
            "addressHint": "Under Old Bridge, Riverfront Ghat",
        },
        {
            "resourceId": "HUB-RG-1",
            "resourceType": "BLANKET_HUB",
            "name": "Riverfront Ghat Blanket Depot",
            "zone": "RIVERFRONT_GHAT",
            "freeCount": 4,
            "heldCount": 0,
            "jacketsCount": 9,
            "lastUpdated": t_fresh,
            "addressHint": "Ghat Steps #4, Riverfront",
        },
        {
            "resourceId": "SHELTER-OB-1",
            "resourceType": "SHELTER",
            "name": "Old Bus Stand Night Shelter",
            "zone": "OLD_BUS_STAND",
            "freeCount": 2,
            "heldCount": 0,
            "essentialsCount": 8,
            "latestEssentialsNote": "Portable heaters & mats",
            "lastUpdated": t_fresh,
            "addressHint": "Bay 9 Shed, Old Bus Stand",
        },
        {
            "resourceId": "HUB-OB-1",
            "resourceType": "BLANKET_HUB",
            "name": "Old Bus Stand Blanket Booth",
            "zone": "OLD_BUS_STAND",
            "freeCount": 5,
            "heldCount": 0,
            "jacketsCount": 13,
            "lastUpdated": t_fresh,
            "addressHint": "Ticket Counter 1, Old Bus Stand",
        },
    ]

    for r in resources:
        j_count = int(r.get("jacketsCount", 0))
        item = {
            "PK": f"RES#{r['resourceId']}",
            "SK": "META",
            "GSI1PK": f"TYPE#{r['resourceType']}",
            "GSI1SK": f"{r['zone']}#{r['lastUpdated']}#{r['resourceId']}",
            "entityType": "RESOURCE",
            "availableCount": r["freeCount"] - r["heldCount"],
            "jacketsCount": j_count,
            "jacketsHeld": 0,
            "jacketsAvailable": j_count,
            "essentialsCount": int(r.get("essentialsCount", 0)),
            "latestEssentialsNote": r.get("latestEssentialsNote", ""),
            "needs": {"beds": 0, "blankets": 0, "jackets": 0, "essentials": 0},
            **r,
        }
        table.put_item(Item=item)
        print(f"Seeded {r['resourceId']} ({r['zone']}) free={r['freeCount']}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Seed demo zones, shelters, and blanket hubs.")
    parser.add_argument("--stack", default="raenbasera-run", help="CloudFormation/SAM stack name")
    parser.add_argument("--region", default="ap-southeast-2", help="AWS region")
    parser.add_argument("--table", default="", help="Optional explicit DynamoDB table name")
    args = parser.parse_args()

    tbl = args.table or get_table_name_from_stack(args.stack, args.region)
    seed(tbl, args.region)
    print(f"Done seeding table: {tbl}")
