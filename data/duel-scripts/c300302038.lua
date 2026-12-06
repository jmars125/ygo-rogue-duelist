-- Rainbow Crystal Collection (SGX1-ENS14).
local s,id=GetID()
local COUNTER_CRYSTALLIZATION=0x1f01

function s.initial_effect(c)
	aux.AddSkillProcedure(c,1,false,nil,nil)
	local e=Effect.CreateEffect(c)
	e:SetType(EFFECT_TYPE_FIELD|EFFECT_TYPE_CONTINUOUS)
	e:SetCode(EVENT_STARTUP)
	e:SetProperty(EFFECT_FLAG_UNCOPYABLE|EFFECT_FLAG_CANNOT_DISABLE)
	e:SetRange(0x5f)
	e:SetCountLimit(1)
	e:SetOperation(s.start)
	c:RegisterEffect(e)
end

function s.start(e,tp)
	e:Reset()
	Duel.Hint(HINT_SKILL_FLIP,tp,id|(1<<32))
	Duel.Hint(HINT_CARD,tp,id)
	local c=e:GetHandler()
	local rep=Effect.CreateEffect(c)
	rep:SetType(EFFECT_TYPE_FIELD|EFFECT_TYPE_CONTINUOUS)
	rep:SetCode(EFFECT_DESTROY_REPLACE)
	rep:SetTarget(s.replace_target)
	rep:SetValue(s.replace_value)
	rep:SetOperation(s.replace_operation)
	Duel.RegisterEffect(rep,tp)
	local fusion=Effect.CreateEffect(c)
	fusion:SetType(EFFECT_TYPE_FIELD)
	fusion:SetCode(EFFECT_EXTRA_FUSION_MATERIAL)
	fusion:SetTargetRange(LOCATION_SZONE,0)
	fusion:SetTarget(function(_,tc) return s.crystallized(tc) end)
	fusion:SetValue(function(_,fc) return fc and fc:IsSetCard(SET_ULTIMATE_CRYSTAL) end)
	Duel.RegisterEffect(fusion,tp)
end

function s.replace_filter(c,tp)
	return c:IsControler(tp) and c:IsLocation(LOCATION_MZONE) and c:IsFaceup()
		and c:IsSetCard(SET_CRYSTAL_BEAST) and not c:IsReason(REASON_REPLACE)
		and not c:IsType(TYPE_TOKEN)
end

function s.replace_target(e,tp,eg,ep,ev,re,r,rp,chk)
	local free=Duel.GetLocationCount(tp,LOCATION_SZONE)
	local eligible=eg:Filter(s.replace_filter,nil,tp)
	if chk==0 then return free>0 and #eligible>0 end
	if not Duel.SelectYesNo(tp,aux.Stringid(id,0)) then return false end
	local selected=eligible
	if #eligible>1 then
		Duel.Hint(HINT_SELECTMSG,tp,HINTMSG_TOFIELD)
		selected=eligible:Select(tp,1,math.min(free,#eligible),nil)
	end
	selected:KeepAlive()
	e:SetLabelObject(selected)
	return true
end

function s.replace_value(e,c)
	return e:GetLabelObject():IsContains(c)
end

function s.crystallized(c)
	return c:IsFaceup() and c:GetCounter(COUNTER_CRYSTALLIZATION)>0
end

function s.replace_operation(e,tp)
	local selected=e:GetLabelObject()
	for tc in selected:Iter() do
		if Duel.MoveToField(tc,tp,tp,LOCATION_SZONE,POS_FACEUP,true) then
			local type_effect=Effect.CreateEffect(e:GetHandler())
			type_effect:SetType(EFFECT_TYPE_SINGLE)
			type_effect:SetCode(EFFECT_CHANGE_TYPE)
			type_effect:SetProperty(EFFECT_FLAG_CANNOT_DISABLE)
			type_effect:SetValue(TYPE_SPELL|TYPE_CONTINUOUS)
			type_effect:SetReset(RESET_EVENT|RESETS_STANDARD)
			tc:RegisterEffect(type_effect)
			tc:EnableCounterPermit(COUNTER_CRYSTALLIZATION,LOCATION_SZONE)
			tc:AddCounter(COUNTER_CRYSTALLIZATION,1)
			Duel.RaiseEvent(tc,EVENT_CUSTOM+47408488,e,0,tp,0,0)
		end
	end
	e:SetLabelObject(nil)
	selected:DeleteGroup()
end
