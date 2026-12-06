// Core 11.0 predates chain-info fields 31–33. Save the activation-time
// properties so effects can use them even after the triggering card moves.
export const modernChainInfo = `
local get_chain_info=Duel.GetChainInfo
local properties={
 [CHAININFO_TRIGGERING_LINK]=Card.GetLink,
 [CHAININFO_TRIGGERING_LSCALE]=Card.GetLeftScale,
 [CHAININFO_TRIGGERING_RSCALE]=Card.GetRightScale,
}
local links={}

local capture=Effect.GlobalEffect()
capture:SetType(EFFECT_TYPE_FIELD|EFFECT_TYPE_CONTINUOUS)
capture:SetCode(EVENT_CHAINING)
capture:SetOperation(function(e,tp,eg,ep,ev,re)
 local card=re and re:GetHandler()
 if not card then return end
 local id=get_chain_info(ev,CHAININFO_CHAIN_ID)
 if not id then return end
 local fields={}
 for key,read in pairs(properties) do fields[key]=read(card) end
 links[id]=fields
end)
Duel.RegisterEffect(capture,0)

local clear=Effect.GlobalEffect()
clear:SetType(EFFECT_TYPE_FIELD|EFFECT_TYPE_CONTINUOUS)
clear:SetCode(EVENT_CHAIN_END)
clear:SetOperation(function() links={} end)
Duel.RegisterEffect(clear,0)

function Duel.GetChainInfo(chain,...)
 local count=select('#',...)
 local legacy=false
 for index=1,count do
  if properties[select(index,...)] then legacy=true break end
 end
 if not legacy then return get_chain_info(chain,...) end
 local values={}
 local fields=links[get_chain_info(chain,CHAININFO_CHAIN_ID)]
 for index=1,count do
  local key=select(index,...)
  local read=properties[key]
  if not read then
   values[index]=get_chain_info(chain,key)
  elseif fields then
   values[index]=fields[key]
  else
   -- Some activation callbacks run before EVENT_CHAINING is dispatched.
   local effect=get_chain_info(chain,CHAININFO_TRIGGERING_EFFECT)
   local card=effect and effect:GetHandler()
   if card then values[index]=read(card) end
  end
 end
 return table.unpack(values,1,count)
end
`;
