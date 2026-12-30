"""Generate a credential-free Apple Shortcut. Run on macOS with npm run iphone."""
import plistlib
from pathlib import Path
import subprocess
import tempfile
from uuid import uuid4


def uid():
    return str(uuid4()).upper()


actions = []


def action(identifier, output=None, **params):
    if output:
        params.update(UUID=uid(), CustomOutputName=output)
    actions.append({"WFWorkflowActionIdentifier": "is.workflow.actions." + identifier,
                    "WFWorkflowActionParameters": params})
    if output:
        return dict(Type="ActionOutput", OutputUUID=params["UUID"], OutputName=output)


def attachment(ref):
    return dict(WFSerializationType="WFTextTokenAttachment", Value=ref)


def text(*parts):
    value = ""
    refs = {}
    for part in parts:
        if isinstance(part, str):
            value += part
        else:
            pos = len(value.encode("utf-16-le")) // 2
            refs["{%d, 1}" % pos] = part
            value += "\ufffc"
    return dict(WFSerializationType="WFTextTokenString",
                Value=dict(string=value, attachmentsByRange=refs))


def fields(**items):
    pairs = [dict(WFItemType=0, WFKey=text(key), WFValue=value)
             for key, value in items.items()]
    return dict(WFSerializationType="WFDictionaryFieldValue",
                Value=dict(WFDictionaryFieldValueItems=pairs))


def get(ref, key, label):
    return action("getvalueforkey", label, WFInput=attachment(ref),
                  WFGetDictionaryValueType="Value", WFDictionaryKey=key)


def post(route, label, **body):
    return action("downloadurl", label, WFURL=text(server, "/api/iphone/", route),
                  WFHTTPMethod="POST", WFHTTPBodyType="JSON", ShowHeaders=True,
                  WFHTTPHeaders=fields(Authorization=text("Bearer ", access)),
                  WFJSONValues=fields(**body))


setup = action("gettext", "Подключение", WFTextActionText="")
config = action("detect.dictionary", "Настройки", WFInput=attachment(setup))
server = get(config, "url", "Трекер")
access = get(config, "key", "Ключ ввода")
menu = uid()
options = ["Голосом", "Текстом"]
action("choosefrommenu", GroupingIdentifier=menu, WFControlFlowMode=0,
       WFMenuItems=options, WFMenuPrompt="Жизнь · Что записать?")
action("choosefrommenu", GroupingIdentifier=menu, WFControlFlowMode=1, WFMenuItemTitle=options[0])
spoken = action("dictatetext", "Диктовка", WFSpeechLanguage="ru-RU", WFDictateTextStopListening="On Tap")
action("alert", WFAlertActionTitle="Распознано", WFAlertActionMessage=text(spoken),
       WFAlertActionCancelButtonShown=False)
voice_menu = uid()
voice_options = ["Отправить", "Дописать голосом", "Исправить текстом"]
action("choosefrommenu", GroupingIdentifier=voice_menu, WFControlFlowMode=0,
       WFMenuItems=voice_options, WFMenuPrompt="Фраза целая? Если диктовка оборвалась — допишите.")
action("choosefrommenu", GroupingIdentifier=voice_menu, WFControlFlowMode=1, WFMenuItemTitle=voice_options[0])
action("gettext", "Готовая запись", WFTextActionText=text(spoken))
action("choosefrommenu", GroupingIdentifier=voice_menu, WFControlFlowMode=1, WFMenuItemTitle=voice_options[1])
more = action("dictatetext", "Дополнение", WFSpeechLanguage="ru-RU", WFDictateTextStopListening="On Tap")
action("gettext", "Склеенная запись", WFTextActionText=text(spoken, " ", more))
action("choosefrommenu", GroupingIdentifier=voice_menu, WFControlFlowMode=1, WFMenuItemTitle=voice_options[2])
action("ask", "Исправленный текст", WFInputType="Text", WFAskActionPrompt="Исправьте или допишите фразу.",
       WFAskActionDefaultAnswer=text(spoken))
action("choosefrommenu", "Голосовая запись", GroupingIdentifier=voice_menu, WFControlFlowMode=2)
action("choosefrommenu", GroupingIdentifier=menu, WFControlFlowMode=1, WFMenuItemTitle=options[1])
action("ask", "Введённый текст", WFInputType="Text", WFAskActionPrompt="Что записать за сегодня?")
entry = action("choosefrommenu", "Запись", GroupingIdentifier=menu, WFControlFlowMode=2)

preview = post("preview", "Разбор", text=text(entry))
message = get(preview, "message", "Проверка")
draft = get(preview, "id", "Номер черновика")
group = uid()
action("conditional", GroupingIdentifier=group, WFControlFlowMode=0, WFCondition=100,
       WFInput=dict(Type="Variable", Variable=attachment(draft)))
action("alert", WFAlertActionTitle="Записать в «Жизнь»?", WFAlertActionMessage=text(message),
       WFAlertActionCancelButtonShown=True)
result = post("confirm", "Сохранение", id=text(draft))
status = get(result, "message", "Статус")
action("showresult", Text=text(status))
action("conditional", GroupingIdentifier=group, WFControlFlowMode=1)
action("showresult", Text=text(message))
action("conditional", GroupingIdentifier=group, WFControlFlowMode=2)

workflow = dict(
    WFWorkflowName="Жизнь", WFWorkflowActions=actions, WFWorkflowTypes=[],
    WFWorkflowClientVersion="2700.0.4", WFWorkflowMinimumClientVersion=900,
    WFWorkflowMinimumClientVersionString="900", WFWorkflowHasOutputFallback=False,
    WFWorkflowOutputContentItemClasses=[],
    WFWorkflowIcon=dict(WFWorkflowIconGlyphNumber=59511, WFWorkflowIconStartColor=4282601983),
    WFWorkflowImportQuestions=[dict(ActionIndex=0, Category="Parameter",
        ParameterKey="WFTextActionText", DefaultValue="",
        Text="Вставь строку из трекера: Настройки → Кнопка действия → Скопировать подключение.")])

if __name__ == "__main__":
    target = Path(__file__).with_name("Жизнь.shortcut")
    with tempfile.TemporaryDirectory() as tmp:
        source = Path(tmp) / target.name
        source.write_bytes(plistlib.dumps(workflow, fmt=plistlib.FMT_BINARY, sort_keys=False))
        subprocess.run(["shortcuts", "sign", "--mode", "anyone", "--input", str(source),
                        "--output", str(target)], check=True)
    print(f"{target.name}: {len(actions)} actions, {target.stat().st_size} bytes")
